/**
 * Email flows end to end, without sending real mail: a tiny SMTP server in this process
 * captures every message, mailboxes are pointed at it, and real app flows are triggered.
 * Checks who it is sent from, who receives it, the wording (incl. edited templates),
 * escaping, the delivery log, disabled templates and permissions.
 *
 *   npm run db:seed && npm run db:seed:dev && npm run dev
 *   npm run test:email:api            (BASE_URL defaults to http://localhost:3000)
 *
 * The app server must be able to reach this machine's 127.0.0.1 (same host).
 */
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import net from "node:net"
import { PrismaClient } from "@prisma/client"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const SMTP_PORT = Number(process.env.TEST_SMTP_PORT ?? 2526)
const prisma = new PrismaClient()
const TAG = `[E2E-MAIL] ${Date.now()}`

// ── A minimal SMTP server: EHLO, AUTH PLAIN/LOGIN (any credentials), MAIL, RCPT, DATA ──
const inbox = []
const server = net.createServer((socket) => {
  socket.setEncoding("utf8")
  let buffer = "", inData = false, data = "", msg = { from: null, to: [] }, authStep = null
  const say = (line) => socket.write(line + "\r\n")
  say("220 test-smtp ready")
  socket.on("data", (chunk) => {
    buffer += chunk
    let i
    while ((i = buffer.indexOf("\r\n")) >= 0) {
      const line = buffer.slice(0, i)
      buffer = buffer.slice(i + 2)
      if (inData) {
        if (line === ".") {
          inData = false
          inbox.push({ ...msg, raw: data, subject: decodeHeader(/^Subject: (.*(?:\r\n[ \t].*)*)/mi.exec(data)?.[1] ?? ""), html: extractHtml(data) })
          msg = { from: null, to: [] }
          data = ""
          say("250 OK queued")
        } else data += (line.startsWith("..") ? line.slice(1) : line) + "\r\n"
        continue
      }
      if (authStep === "user") { authStep = "pass"; say("334 UGFzc3dvcmQ6"); continue }
      if (authStep === "pass") { authStep = null; say("235 Authenticated"); continue }
      const cmd = line.slice(0, 4).toUpperCase()
      if (cmd === "EHLO") { socket.write("250-test-smtp\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n") }
      else if (cmd === "HELO") say("250 test-smtp")
      else if (cmd === "AUTH") { if (/LOGIN/i.test(line)) { authStep = "user"; say("334 VXNlcm5hbWU6") } else say("235 Authenticated") }
      else if (cmd === "MAIL") { msg.from = /<([^>]*)>/.exec(line)?.[1]; say("250 OK") }
      else if (cmd === "RCPT") { msg.to.push(/<([^>]*)>/.exec(line)?.[1]); say("250 OK") }
      else if (cmd === "DATA") { inData = true; say("354 End with .") }
      else if (cmd === "RSET") { msg = { from: null, to: [] }; say("250 OK") }
      else if (cmd === "NOOP") say("250 OK")
      else if (cmd === "QUIT") { say("221 Bye"); socket.end() }
      else say("250 OK")
    }
  })
  socket.on("error", () => {})
})
function decodeHeader(v) {
  return v.replace(/\r\n[ \t]/g, " ").replace(/=\?utf-8\?([BQ])\?([^?]*)\?=/gi, (_, enc, text) =>
    enc.toUpperCase() === "B" ? Buffer.from(text, "base64").toString("utf8") : Buffer.from(text.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, "%$1"), "utf8").toString().replace(/(%[0-9A-F]{2})+/gi, (m) => decodeURIComponent(m)),
  ).replace(/\s+/g, " ").trim()
}
function extractHtml(raw) {
  const part = raw.split(/Content-Type: text\/html/i)[1] ?? ""
  const body = part.split(/\r\n\r\n/).slice(1).join("\r\n\r\n").split(/\r\n--/)[0]
  if (/Content-Transfer-Encoding: base64/i.test(part.split(/\r\n\r\n/)[0])) return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8")
  return body.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
}
const waitFor = async (pred, ms = 15_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) { const hit = inbox.find(pred); if (hit) return hit; await new Promise((r) => setTimeout(r, 200)) }
  return null
}

// ── App sessions ──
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

let admin, designer, anon, users, saved = {}
const cleanup = { tasks: [], posts: [] }

before(async () => {
  await new Promise((res) => server.listen(SMTP_PORT, "127.0.0.1", res))
  admin = await session("admin@gmail.com", "admin@123")
  designer = await session("designer@seed.test")
  anon = await session(null)
  users = Object.fromEntries((await prisma.user.findMany({ where: { OR: [{ email: { endsWith: "@seed.test" } }, { email: "admin@gmail.com" }] }, select: { id: true, email: true, name: true } })).map((u) => [u.email.split("@")[0], u]))
  // Remember existing mailboxes so they can be put back exactly.
  saved.mailboxes = await prisma.smtpDetails.findMany()
  saved.templates = await prisma.emailTemplate.findMany()
})

after(async () => {
  await prisma.task.deleteMany({ where: { id: { in: cleanup.tasks } } })
  await prisma.post.deleteMany({ where: { id: { in: cleanup.posts } } })
  await prisma.smtpDetails.deleteMany({ where: { userId: { in: [users.admin.id, users.manager.id] } } })
  for (const m of saved.mailboxes) await prisma.smtpDetails.upsert({ where: { userId: m.userId }, create: m, update: m })
  await prisma.emailTemplate.deleteMany({})
  for (const t of saved.templates) await prisma.emailTemplate.create({ data: t })
  await prisma.emailLog.deleteMany({ where: { OR: [{ subject: { contains: "E2E-MAIL" } }, { toAddress: { contains: "@seed.test" }, createdAt: { gte: new Date(Date.now() - 3600_000) } }] } })
  await prisma.$disconnect()
  server.close()
})

const mailbox = (port = SMTP_PORT) => ({ host: "127.0.0.1", port, encryption: "NONE", username: "", password: "test-pass", isActive: true })

test("settings: mailboxes are verified on save, failures are recorded, and one is the default", async () => {
  const ok = await admin(`/api/settings/email/mailboxes/${users.admin.id}`, { method: "PUT", json: { ...mailbox(), username: "admin@agency.test", fromName: "Agency Admin" } })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))
  assert.equal(ok.body.verified, true, "a real SMTP login succeeded")
  assert.ok(!JSON.stringify(ok.body).includes("test-pass"), "the password is never returned")
  const stored = await prisma.smtpDetails.findUnique({ where: { userId: users.admin.id }, select: { password: true } })
  assert.notEqual(stored.password, "test-pass", "stored encrypted")

  const bad = await admin(`/api/settings/email/mailboxes/${users.manager.id}`, { method: "PUT", json: { ...mailbox(SMTP_PORT + 7), username: "manager@agency.test" } })
  assert.equal(bad.status, 200)
  assert.equal(bad.body.verified, false)
  assert.ok(bad.body.error, "the provider's refusal is shown")

  assert.equal((await admin(`/api/settings/email/mailboxes/${users.manager.id}/default`, { method: "POST" })).status, 409, "a failing mailbox can't be the default")
  assert.equal((await admin(`/api/settings/email/mailboxes/${users.admin.id}/default`, { method: "POST" })).status, 200)
  assert.equal(await prisma.smtpDetails.count({ where: { isOrgDefault: true } }), 1)

  const list = await admin("/api/settings/email/mailboxes?state=failing")
  assert.ok(list.body.items.some((u) => u.id === users.manager.id))
  assert.ok(!/"password"\s*:/.test(JSON.stringify(list.body)), "no password field in the list")
  assert.equal((await designer("/api/settings/email/mailboxes")).status, 403)
  assert.equal((await anon("/api/settings/email/mailboxes")).status, 401)
})

test("task assigned: sent from the assigner's own mailbox, personalised, logged", async () => {
  const r = await admin("/api/tasks", { method: "POST", json: { title: `${TAG} <b>caption</b> & hashtags`, assigneeIds: [users.designer.id], priority: "HIGH" } })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  cleanup.tasks.push(r.body.task.id)
  const mail = await waitFor((m) => m.to.includes(users.designer.email) && m.subject.includes("E2E-MAIL"))
  assert.ok(mail, "the designer received it")
  assert.equal(mail.from, "admin@agency.test", "from the admin's mailbox")
  assert.match(mail.subject, /^New task: /)
  assert.ok(mail.html.includes("&lt;b&gt;caption&lt;/b&gt;"), "the title is escaped, not rendered as HTML")
  assert.ok(mail.html.includes(`Hi ${users.designer.name.split(" ")[0]}`), "greets the recipient by name")
  assert.ok(mail.html.includes(`/dashboard/tasks?task=${r.body.task.id}`), "links to the task")
  const log = await prisma.emailLog.findFirst({ where: { templateKey: "task.assigned", toAddress: users.designer.email }, orderBy: { createdAt: "desc" } })
  assert.equal(log.status, "SENT")
  assert.equal(log.senderSource, `user:${users.admin.id}`)
})

test("approval workflow: submitting a post emails the project manager (it sent nothing before)", async () => {
  const project = await prisma.project.findFirst({ where: { name: { startsWith: "[SEED] Acme" }, isActive: true }, select: { id: true, managerId: true } })
  const post = await prisma.post.create({ data: { title: `${TAG} Diwali reel`, type: "REEL", projectId: project.id, createdById: users.admin.id, status: "DRAFT" } })
  cleanup.posts.push(post.id)
  const r = await admin(`/api/posts/${post.id}/workflow`, { method: "POST", json: { action: "SUBMIT" } })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const manager = await prisma.user.findUnique({ where: { id: project.managerId }, select: { email: true } })
  const mail = await waitFor((m) => m.to.includes(manager.email) && m.subject.includes("Diwali reel"))
  assert.ok(mail, "the manager was emailed")
  assert.match(mail.subject, /^Approval needed: /)
  assert.ok(mail.html.includes(`/dashboard/projects/posts/${post.id}`))
})

test("templates: an admin's edit is what gets sent; unknown variables are refused; reset restores", async () => {
  const bad = await admin("/api/settings/email/templates/task.assigned", { method: "PUT", json: { subject: "Hi {{salary}}", body: "x", enabled: true } })
  assert.equal(bad.status, 422)
  assert.match(bad.body.error, /salary/)
  const ok = await admin("/api/settings/email/templates/task.assigned", { method: "PUT", json: { subject: "Fresh work for you: {{taskTitle}}", body: "Hello {{recipientName}} — **{{taskTitle}}** is yours. Due {{dueDate}}.", enabled: true } })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))

  const t = await admin("/api/tasks", { method: "POST", json: { title: `${TAG} edited template`, assigneeIds: [users.designer.id] } })
  cleanup.tasks.push(t.body.task.id)
  const mail = await waitFor((m) => m.subject.includes("edited template"))
  assert.match(mail.subject, /^Fresh work for you: /, "the edited subject was used")
  assert.ok(mail.html.includes("is yours"))

  const test1 = await admin("/api/settings/email/templates/post.approved/test", { method: "POST", json: { subject: "Preview {{postTitle}} E2E-MAIL", body: "Hello {{recipientName}}" } })
  assert.equal(test1.status, 200, JSON.stringify(test1.body))
  assert.ok(await waitFor((m) => m.subject === "Preview Diwali carousel — Day 1 E2E-MAIL"), "test send uses example values")

  assert.equal((await admin("/api/settings/email/templates/task.assigned", { method: "DELETE" })).status, 200)
  assert.equal(await prisma.emailTemplate.count({ where: { key: "task.assigned" } }), 0)
  assert.equal((await designer("/api/settings/email/templates/task.assigned", { method: "PUT", json: { subject: "x", body: "y" } })).status, 403)
})

test("a turned-off email is not sent and is logged as skipped", async () => {
  await admin("/api/settings/email/templates/task.assigned", { method: "PUT", json: { subject: "New task: {{taskTitle}}", body: "Hi", enabled: false } })
  const before = inbox.length
  const t = await admin("/api/tasks", { method: "POST", json: { title: `${TAG} muted`, assigneeIds: [users.designer.id] } })
  cleanup.tasks.push(t.body.task.id)
  await new Promise((r) => setTimeout(r, 2500))
  assert.ok(!inbox.slice(before).some((m) => m.subject.includes("muted")))
  const log = await prisma.emailLog.findFirst({ where: { templateKey: "task.assigned", subject: { contains: "muted" } } })
  assert.equal(log?.status, "SKIPPED")
  await admin("/api/settings/email/templates/task.assigned", { method: "DELETE" })
})

test("password reset is sent from the organization mailbox; the delivery log is visible to admins", async () => {
  const r = await anon("/api/auth/forgot-password", { method: "POST", json: { email: users.designer.email } })
  assert.equal(r.status, 200)
  const mail = await waitFor((m) => m.to.includes(users.designer.email) && /Reset your/.test(m.subject))
  assert.ok(mail, "reset email delivered")
  assert.equal(mail.from, "admin@agency.test", "system mail uses the organization default")
  assert.ok(/\/auth\/reset-password\?token=/.test(mail.html))
  const logs = await admin("/api/settings/email/logs?status=SENT&pageSize=50")
  assert.equal(logs.status, 200)
  assert.ok(logs.body.items.some((l) => l.templateKey === "auth.password_reset"))
  assert.equal((await designer("/api/settings/email/logs")).status, 403)
})
