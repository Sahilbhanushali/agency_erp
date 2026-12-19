/**
 * Reminders, sticky notes and the notification endpoint, against a RUNNING app and the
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
  return async (path, { method = "GET", json } = {}) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(BASE + path, { method, headers: { cookie: ck(), ...(json ? { "content-type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined })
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
const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString()

after(async () => {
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
