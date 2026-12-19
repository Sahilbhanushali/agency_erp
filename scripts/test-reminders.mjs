/**
 * Reminders, sticky notes, notification settings and the notification endpoint, against a RUNNING app and the
 * dev seed (manager@seed.test assigns work to designer@seed.test). Cleans up after itself.
 *
 *   npm run dev
 *   npm run test:reminders:api      (BASE_URL defaults to http://localhost:3000)
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { PrismaClient } from "@prisma/client"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const prisma = new PrismaClient()
const TAG = `[E2E-REM ${Date.now().toString(36)}]`

async function session(email, password = "test@1234") {
  const jar = new Map()
  const keep = (r) => { for (const c of r.headers.getSetCookie()) { const [p] = c.split(";"); const i = p.indexOf("="); jar.set(p.slice(0, i), p.slice(i + 1)) } }
  const ck = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ")
  if (email) {
    let r = await fetch(BASE + "/api/auth/csrf"); keep(r); const { csrfToken } = await r.json()
    r = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { cookie: ck(), "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrfToken, email, password, json: "true" }) }); keep(r)
  }
  return async (path, { method = "GET", json, form } = {}) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(BASE + path, { method, headers: { cookie: ck(), ...(json ? { "content-type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : form })
      const type = res.headers.get("content-type") ?? ""
      if (type.startsWith("audio/")) return { status: res.status, body: Buffer.from(await res.arrayBuffer()), headers: res.headers }
      const text = await res.text()
      let body; try { body = JSON.parse(text) } catch { body = text }
      if (res.status >= 404 && typeof body === "string" && text.startsWith("<!DOCTYPE") && attempt < 3) { await new Promise((r) => setTimeout(r, 1500)); continue }
      return { status: res.status, body }
    }
  }
}

const manager = await session("manager@seed.test")
const designer = await session("designer@seed.test")
const anon = await session(null)
const designerId = (await prisma.user.findUniqueOrThrow({ where: { email: "designer@seed.test" }, select: { id: true } })).id
// The designer's own notification settings, put back exactly as they were afterwards.
const savedPrefs = await prisma.notificationPreference.findUnique({ where: { userId: designerId }, select: { prefs: true } })
const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString()

after(async () => {
  await prisma.notificationPreference.deleteMany({ where: { userId: designerId } })
  await prisma.notificationSound.deleteMany({ where: { userId: designerId } })
  if (savedPrefs) await prisma.notificationPreference.create({ data: { userId: designerId, prefs: savedPrefs.prefs } })
  await prisma.notification.deleteMany({ where: { title: { startsWith: TAG } } })
  await prisma.emailLog.deleteMany({ where: { subject: { contains: TAG } } })
  await prisma.stickyNote.deleteMany({ where: { text: { startsWith: TAG } } })
  await prisma.task.deleteMany({ where: { title: { startsWith: TAG } } })
  await prisma.$disconnect()
})

let taskId
test("work assigned to someone reminds them, and the person who assigned it sees how it goes", async () => {
  const mk = await manager("/api/tasks", { method: "POST", json: { title: `${TAG} Cut the reel`, assigneeIds: [designerId], dueDate: yesterday, priority: "HIGH" } })
  assert.ok([200, 201].includes(mk.status), JSON.stringify(mk.body))
  taskId = mk.body.task?.id ?? mk.body.id
  assert.ok(taskId)

  const mine = await designer("/api/me/pending-work")
  assert.equal(mine.status, 200)
  const item = mine.body.items.find((i) => i.taskId === taskId)
  assert.ok(item, "the assignee is reminded")
  assert.equal(item.group, "mine")
  assert.equal(item.kind, "task_overdue")
  assert.equal(item.urgent, true)
  assert.deepEqual(item.actions.map((a) => a.label), ["Start", "Mark done"])
  // The sidebar counts: My Tasks includes it, and approvals is the full pending count.
  const m = mine.body.modules
  assert.ok(m.tasks >= mine.body.items.filter((i) => i.taskId).length && m.tasks >= 1, JSON.stringify(m))
  assert.equal(m.posts, mine.body.items.filter((i) => i.group === "mine" && !i.taskId).length)
  assert.equal(m.approvals, mine.body.counts.approvals)

  const lead = await manager("/api/me/pending-work")
  const update = lead.body.items.find((i) => i.href.endsWith(taskId) && i.group === "updates")
  assert.equal(update?.kind, "update_overdue", "whoever assigned it sees it is overdue")
  assert.ok(!lead.body.items.some((i) => i.group === "mine" && i.taskId === taskId), "…but it is not on their own plate")
})

test("finishing it from the reminder clears it and tells the person who assigned it", async () => {
  const done = await designer(`/api/tasks/${taskId}`, { method: "PATCH", json: { status: "DONE" } })
  assert.equal(done.status, 200, JSON.stringify(done.body))
  const mine = await designer("/api/me/pending-work")
  assert.ok(!mine.body.items.some((i) => i.taskId === taskId), "done work stops reminding")
  const lead = await manager("/api/me/pending-work")
  const update = lead.body.items.find((i) => i.kind === "update_done" && i.href.endsWith(taskId))
  assert.ok(update, "the manager is told it is finished")
  assert.match(update.detail, /marked it done/)
})

test("reminders are only ever about the caller", async () => {
  assert.equal((await anon("/api/me/pending-work")).status, 401)
  const mine = await designer("/api/me/pending-work")
  for (const i of mine.body.items.filter((x) => x.group === "mine" && x.taskId)) {
    const t = await prisma.task.findUnique({ where: { id: i.taskId }, select: { assignees: { select: { id: true } } } })
    assert.ok(t.assignees.some((a) => a.id === designerId), `${i.title} is assigned to them`)
  }
})

test("sticky notes: private, validated, linkable only to your own tasks", async () => {
  assert.equal((await anon("/api/me/notes")).status, 401)
  const bad = await designer("/api/me/notes", { method: "POST", json: { text: "x", color: "neon" } })
  assert.equal(bad.status, 422)

  const mk = await designer("/api/me/notes", { method: "POST", json: { text: `${TAG} call the printer`, taskId, x: 100, y: 120 } })
  assert.equal(mk.status, 201, JSON.stringify(mk.body))
  assert.equal(mk.body.task.id, taskId, "linked to a task they're assigned to")
  const noteId = mk.body.id

  const moved = await designer(`/api/me/notes/${noteId}`, { method: "PATCH", json: { x: 400, y: 300, color: "pink" } })
  assert.equal(moved.status, 200)
  assert.equal(moved.body.text, `${TAG} call the printer`, "a move doesn't touch the text")
  assert.deepEqual([moved.body.x, moved.body.y, moved.body.color], [400, 300, "pink"])

  assert.equal((await manager(`/api/me/notes/${noteId}`, { method: "PATCH", json: { text: "mine now" } })).status, 404, "nobody else can edit it")
  assert.equal((await manager(`/api/me/notes/${noteId}`, { method: "DELETE" })).status, 404, "or delete it")
  assert.ok(!(await manager("/api/me/notes")).body.notes.some((n) => n.id === noteId), "or see it")

  const other = await prisma.task.create({ data: { title: `${TAG} someone else's`, createdById: (await prisma.user.findUniqueOrThrow({ where: { email: "admin@gmail.com" }, select: { id: true } })).id } })
  // Someone who can only read tasks may not hang notes on a task that isn't theirs.
  const perms = await prisma.permission.findMany({ where: { name: { in: ["dashboard:read", "tasks:read"] } }, select: { id: true } })
  const role = await prisma.role.upsert({ where: { name: "[E2E] Task reader" }, create: { name: "[E2E] Task reader" }, update: {}, select: { id: true } })
  await prisma.rolePermission.deleteMany({ where: { roleId: role.id } })
  await prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) })
  const { password } = await prisma.user.findUniqueOrThrow({ where: { email: "designer@seed.test" }, select: { password: true } })
  await prisma.user.upsert({ where: { email: "e2e-task-reader@seed.test" }, create: { email: "e2e-task-reader@seed.test", name: "E2E Task Reader", password, roleId: role.id, isActive: true }, update: { roleId: role.id, isActive: true, password } })
  const reader = await session("e2e-task-reader@seed.test")
  assert.equal((await reader("/api/me/notes", { method: "POST", json: { text: `${TAG} x`, taskId: other.id } })).status, 403)
  // With tasks:update (the seed Designer has it) any task may be linked — they can edit it anyway.
  assert.equal((await designer("/api/me/notes", { method: "POST", json: { text: `${TAG} x`, taskId: other.id } })).status, 201)

  assert.equal((await designer(`/api/me/notes/${noteId}`, { method: "DELETE" })).status, 200)
  assert.equal(await prisma.stickyNote.count({ where: { id: noteId } }), 0)
})

test("nobody without user management can push a notification to someone", async () => {
  const body = { title: "Your password expired", message: "Log in at evil.example", userId: designerId }
  assert.equal((await anon("/api/notifications", { method: "POST", json: body })).status, 401)
  assert.equal((await designer("/api/notifications", { method: "POST", json: body })).status, 403)
  assert.equal(await prisma.notification.count({ where: { title: "Your password expired" } }), 0)
})

test("notification settings: defaults until changed, own only, and they filter the bell and email", async () => {
  assert.equal((await anon("/api/me/notification-preferences")).status, 401)
  assert.equal((await designer("/api/me/notification-preferences", { method: "DELETE" })).status, 200)

  const defaults = await designer("/api/me/notification-preferences")
  assert.equal(defaults.status, 200)
  assert.equal(defaults.body.popup, "always")
  assert.equal(defaults.body.sound, true)
  assert.ok(Object.values(defaults.body.categories).every((c) => c.inApp && c.email), "everything on by default")

  for (const bad of [{ popup: "sometimes" }, { categories: { tasks: { inApp: "no", email: true } } }, { categories: { secret: { inApp: true, email: true } } }, { userId: 1 }]) {
    assert.equal((await designer("/api/me/notification-preferences", { method: "PATCH", json: bad })).status, 422, JSON.stringify(bad))
  }

  // Three unread notifications: a task, a post approval, and a link-less document check.
  const rows = [
    { title: `${TAG} task`, link: "/dashboard/tasks?task=x" },
    { title: `${TAG} approved`, link: "/dashboard/projects/posts/x" },
    { title: `${TAG} Document verified`, link: null },
  ]
  for (const r of rows) await prisma.notification.create({ data: { ...r, message: "e2e", userId: designerId } })
  const titles = async () => (await designer("/api/notifications")).body.map((n) => n.title).filter((t) => t.startsWith(TAG))
  assert.equal((await titles()).length, 3)

  const off = await designer("/api/me/notification-preferences", { method: "PATCH", json: { categories: { tasks: { inApp: false, email: false } }, sound: false } })
  assert.equal(off.status, 200)
  assert.equal(off.body.categories.tasks.inApp, false)
  assert.equal(off.body.categories.approvals.inApp, true, "one switch never resets another")
  assert.equal(off.body.popup, "always")
  const after = await titles()
  assert.ok(!after.includes(`${TAG} task`), "muted category is hidden from the bell")
  assert.ok(after.includes(`${TAG} approved`) && after.includes(`${TAG} Document verified`), "other categories, and rows without a link, still show")

  // Email: assigning a task to them is logged as skipped, not sent.
  const mk = await manager("/api/tasks", { method: "POST", json: { title: `${TAG} Email check`, assigneeIds: [designerId], priority: "LOW" } })
  assert.ok([200, 201].includes(mk.status), JSON.stringify(mk.body))
  let log
  for (let i = 0; i < 20 && !log; i++) {
    await new Promise((r) => setTimeout(r, 500))
    log = await prisma.emailLog.findFirst({ where: { templateKey: "task.assigned", toAddress: "designer@seed.test", subject: { contains: `${TAG} Email check` } }, select: { status: true, error: true } })
  }
  assert.equal(log?.status, "SKIPPED", JSON.stringify(log))
  assert.match(log.error, /notification settings/)

  // Nobody else's settings changed.
  const mgr = await manager("/api/me/notification-preferences")
  assert.equal(mgr.body.categories.tasks.inApp, true)

  const reset = await designer("/api/me/notification-preferences", { method: "DELETE" })
  assert.equal(reset.body.categories.tasks.inApp, true)
  assert.equal((await titles()).length, 3, "turning it back on brings them back")
})

/** A tiny valid WAV: 8 kHz mono 8-bit, 0.1 s of silence. */
function wav() {
  const samples = 800
  const b = Buffer.alloc(44 + samples, 128)
  b.write("RIFF", 0); b.writeUInt32LE(36 + samples, 4); b.write("WAVE", 8); b.write("fmt ", 12)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(samples, 40)
  return b
}
const fileForm = (bytes, name, type) => { const f = new FormData(); f.append("file", new Blob([bytes], { type }), name); return f }

test("custom alert sounds: tones and volume validated, own upload only, real audio only", async () => {
  assert.equal((await anon("/api/me/notification-sound?kind=normal")).status, 401)
  assert.equal((await designer("/api/me/notification-sound?kind=loud")).status, 422)

  for (const bad of [{ tones: { normal: "kazoo" } }, { volume: 150 }, { volume: -1 }, { tones: { quiet: "chime" } }]) {
    assert.equal((await designer("/api/me/notification-preferences", { method: "PATCH", json: bad })).status, 422, JSON.stringify(bad))
  }
  const toned = await designer("/api/me/notification-preferences", { method: "PATCH", json: { tones: { urgent: "siren" }, volume: 60 } })
  assert.equal(toned.status, 200)
  assert.deepEqual(toned.body.tones, { normal: "chime", urgent: "siren" }, "one tone changes, the other keeps its default")
  assert.equal(toned.body.volume, 60)

  // Not audio, whatever it claims to be.
  const html = Buffer.from("<html><script>alert(1)</script></html>".padEnd(64, " "))
  assert.equal((await designer("/api/me/notification-sound?kind=normal", { method: "POST", form: fileForm(html, "x.mp3", "audio/mpeg") })).status, 415)
  // Too big.
  const big = Buffer.concat([wav(), Buffer.alloc(1024 * 1024)])
  assert.equal((await designer("/api/me/notification-sound?kind=normal", { method: "POST", form: fileForm(big, "big.wav", "audio/wav") })).status, 413)

  const up = await designer("/api/me/notification-sound?kind=normal", { method: "POST", form: fileForm(wav(), "My <b>ding</b>.wav", "text/html") })
  assert.equal(up.status, 201, JSON.stringify(up.body))
  assert.equal(up.body.name, "My bdingb.wav", "name is cleaned for display")

  const prefs = await designer("/api/me/notification-preferences")
  assert.equal(prefs.body.customSounds.normal?.size, wav().length)
  assert.equal(prefs.body.customSounds.urgent, undefined)

  const got = await designer("/api/me/notification-sound?kind=normal")
  assert.equal(got.status, 200)
  assert.equal(got.headers.get("content-type"), "audio/wav", "type comes from the bytes, not the upload's claim")
  assert.equal(got.headers.get("x-content-type-options"), "nosniff")
  assert.ok(got.body.equals(wav()))

  assert.equal((await manager("/api/me/notification-sound?kind=normal")).status, 404, "nobody else can fetch it")
  assert.equal((await manager("/api/me/notification-sound?kind=normal", { method: "DELETE" })).status, 404, "…or delete it")

  assert.equal((await designer("/api/me/notification-sound?kind=normal", { method: "DELETE" })).status, 200)
  assert.equal((await designer("/api/me/notification-sound?kind=normal", { method: "DELETE" })).status, 404)
  assert.equal((await designer("/api/me/notification-preferences")).body.customSounds.normal, undefined)
})
