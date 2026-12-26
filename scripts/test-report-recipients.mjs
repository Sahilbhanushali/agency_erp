/**
 * Who gets the project status report, and that deactivated people can't be given work.
 * Runs against a RUNNING app and the local seed data; nothing is emailed (the report is
 * checked through its dry run) and everything it changes is put back.
 *
 *   npm run test:report-recipients:api            # BASE_URL defaults to http://localhost:3000
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import bcrypt from "bcryptjs"
import { PrismaClient } from "@prisma/client"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const host = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").hostname
  } catch {
    return ""
  }
})()
if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
  console.error("Refusing to run: DATABASE_URL is not a local database.")
  process.exit(1)
}

const TAG = "[RR-TEST]"
const JOB = "daily-delay-report"
const prisma = new PrismaClient()

class Session {
  cookies = new Map()
  store(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";")
      const i = pair.indexOf("=")
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1))
    }
  }
  async req(path, { method = "GET", json, form } = {}) {
    const res = await fetch(BASE + path, {
      method,
      redirect: "manual",
      headers: {
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(json ? { "content-type": "application/json" } : {}),
        ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body: json ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined,
    })
    this.store(res)
    let body = null
    try {
      body = await res.json()
    } catch {}
    return { status: res.status, body }
  }
}
async function signIn(email, password = "test@1234") {
  const s = new Session()
  const { body } = await s.req("/api/auth/csrf")
  await s.req("/api/auth/callback/credentials", {
    method: "POST",
    form: { csrfToken: body.csrfToken, email, password, json: "true", callbackUrl: BASE + "/dashboard" },
  })
  assert.ok((await s.req("/api/auth/session")).body?.user?.email, `could not sign in as ${email} — run the seeds first`)
  return s
}

const manager = await signIn("manager@seed.test")
const designer = await signIn("designer@seed.test")
const managerUser = await prisma.user.findUnique({ where: { email: "manager@seed.test" }, select: { id: true, email: true } })
const designerUser = await prisma.user.findUnique({ where: { email: "designer@seed.test" }, select: { id: true, email: true, roleId: true } })
// A deactivated colleague: kept between runs like the other e2e fixtures (never deleted).
const gone = await prisma.user.upsert({
  where: { email: "e2e-deactivated@seed.test" },
  create: { email: "e2e-deactivated@seed.test", name: "E2E Deactivated", password: await bcrypt.hash(`x-${Date.now()}`, 10), roleId: designerUser.roleId, isActive: false },
  update: { isActive: false, roleId: designerUser.roleId },
  select: { id: true, email: true },
})
const seed = await prisma.project.findFirst({ where: { name: { startsWith: "[SEED] Acme" } }, select: { clientId: true } })

// The job's recipient settings are restored exactly as found.
await manager.req("/api/jobs") // creates the job row if this database has never listed jobs
const jobBefore = await prisma.scheduledJob.findUnique({ where: { key: JOB }, select: { recipientMode: true, recipientUserIds: true, recipientEmails: true, options: true } })
await prisma.scheduledJob.update({ where: { key: JOB }, data: { recipientMode: "AUTO", options: { teamLeads: false } } })

// A project managed by the manager, with the designer and the deactivated person on its team,
// and a post due in two days with no design yet — so it is "delayed" and in the report.
const project = await prisma.project.create({
  data: {
    name: `${TAG} Status`,
    clientId: seed?.clientId ?? null,
    managerId: managerUser.id,
    startDate: new Date(),
    assignedUsers: { connect: [{ id: designerUser.id }, { id: gone.id }] },
    posts: { create: { title: `${TAG} due soon`, type: "PHOTO", status: "DRAFT", designerHeadApproval: "DRAFT", scheduledAt: new Date(Date.now() + 2 * 86_400_000) } },
  },
  select: { id: true },
})
const S = `/api/projects/${project.id}/report-settings`

after(async () => {
  await prisma.task.deleteMany({ where: { title: { startsWith: TAG } } })
  await prisma.post.deleteMany({ where: { projectId: project.id } })
  await prisma.project.delete({ where: { id: project.id } }).catch(() => {})
  await prisma.auditLog.deleteMany({ where: { entityId: project.id } })
  if (jobBefore) {
    await prisma.scheduledJob.update({
      where: { key: JOB },
      data: {
        recipientMode: jobBefore.recipientMode,
        recipientUserIds: jobBefore.recipientUserIds ?? undefined,
        recipientEmails: jobBefore.recipientEmails ?? undefined,
        options: jobBefore.options ?? null,
      },
    })
  }
  await prisma.$disconnect()
})

const preview = async () => {
  const res = await manager.req("/api/reports/project-status")
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return new Map(res.body.deliveries.map((d) => [d.to, d]))
}

// ── Report recipients ────────────────────────────────────────────────────────────
test("the manager gets the report; team members never do", async () => {
  const to = await preview()
  assert.ok(to.get(managerUser.email)?.reasons.includes("manager"), "manager is sent their project")
  assert.equal(to.has(designerUser.email), false, "a team member is not sent it")
  assert.equal(to.has(gone.email), false)
})

test("team lead: per project, or the default for all projects", async () => {
  assert.equal((await manager.req(S, { method: "PATCH", json: { teamLeadId: designerUser.id } })).status, 200)
  assert.equal((await preview()).has(designerUser.email), false, "default is off, so the lead is not sent it")

  // Default on (Settings → Scheduled jobs) — the lead now gets their project.
  assert.equal((await manager.req(`/api/jobs/${JOB}`, { method: "PATCH", json: { teamLeads: true } })).status, 200)
  const on = await preview()
  assert.ok(on.get(designerUser.email)?.reasons.includes("team lead"))
  assert.equal(on.get(designerUser.email).projects >= 1, true)

  // This project says never — overrides the default.
  const off = await manager.req(S, { method: "PATCH", json: { teamLeadReport: false } })
  assert.equal(off.status, 200)
  assert.equal(off.body.leadGetsReport, false)
  assert.equal((await preview()).has(designerUser.email), false)

  // Default off, this project always — the lead gets it.
  await manager.req(`/api/jobs/${JOB}`, { method: "PATCH", json: { teamLeads: false } })
  await manager.req(S, { method: "PATCH", json: { teamLeadReport: true } })
  assert.ok((await preview()).has(designerUser.email))

  // "Only the people I choose" sends to that list alone — not managers or leads.
  await prisma.scheduledJob.update({ where: { key: JOB }, data: { recipientMode: "EXPLICIT", recipientEmails: ["reports-inbox@example.test"], recipientUserIds: [] } })
  const explicit = await preview()
  assert.deepEqual([...explicit.keys()], ["reports-inbox@example.test"])
  await prisma.scheduledJob.update({ where: { key: JOB }, data: { recipientMode: "AUTO" } })

  assert.ok(await prisma.auditLog.count({ where: { action: "PROJECT_REPORT_RECIPIENTS_UPDATE", entityId: project.id } }) >= 3, "changes are audited")
})

test("only an admin or the project's manager may change it; the lead must be an active team member", async () => {
  const mine = await designer.req(S)
  assert.ok([200, 404].includes(mine.status))
  if (mine.status === 200) assert.equal(mine.body.canEdit, false)
  assert.ok([403, 404].includes((await designer.req(S, { method: "PATCH", json: { teamLeadReport: false } })).status))

  const outsider = await prisma.user.findFirst({ where: { isActive: true, id: { notIn: [managerUser.id, designerUser.id] } }, select: { id: true } })
  if (outsider) assert.equal((await manager.req(S, { method: "PATCH", json: { teamLeadId: outsider.id } })).status, 422, "not on the team")
  const res = await manager.req(S, { method: "PATCH", json: { teamLeadId: gone.id } })
  assert.equal(res.status, 422)
  assert.match(res.body.error, /deactivated/)
  assert.equal((await manager.req(S, { method: "PATCH", json: { bogus: 1 } })).status, 422)
})

// ── Deactivated people ───────────────────────────────────────────────────────────
test("deactivated people are not offered and can't be given work", async () => {
  const users = await manager.req("/api/users")
  assert.equal(users.status, 200)
  const list = Array.isArray(users.body) ? users.body : users.body.items ?? users.body.users ?? []
  assert.equal(list.some((u) => u.id === gone.id), false, "not in the people list")

  const task = await manager.req("/api/tasks", { method: "POST", json: { title: `${TAG} task`, assigneeIds: [gone.id] } })
  assert.equal(task.status, 422, JSON.stringify(task.body))
  assert.match(task.body.error, /deactivated/)
  const ok = await manager.req("/api/tasks", { method: "POST", json: { title: `${TAG} task ok`, assigneeIds: [designerUser.id] } })
  assert.equal(ok.status, 201, JSON.stringify(ok.body))

  const post = await prisma.post.findFirst({ where: { projectId: project.id }, select: { id: true } })
  const assign = await manager.req(`/api/posts/${post.id}/assign`, { method: "PATCH", json: { assignedToId: gone.id } })
  assert.equal(assign.status, 422, JSON.stringify(assign.body))
  assert.match(assign.body.error, /deactivated/)

  const todo = await manager.req("/api/todos", { method: "POST", json: { title: `${TAG} plan`, userId: gone.id } })
  assert.ok([403, 422].includes(todo.status), `todo for a deactivated person: ${todo.status}`)
})
