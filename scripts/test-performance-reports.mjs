/**
 * Employee performance reports — end-to-end against a RUNNING app and the dev seed.
 * Expected numbers are worked out by hand from the seed's tasks (prisma/seed-dev.mjs,
 * anchored to last month) and docs/reports/metric-definitions.md.
 *
 *   npm run db:seed && npm run db:seed:dev && npm run dev
 *   npm run test:reports:api        (BASE_URL defaults to http://localhost:3000)
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { PrismaClient } from "@prisma/client"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const prisma = new PrismaClient()

async function session(email) {
  const jar = new Map()
  const keep = (r) => { for (const c of r.headers.getSetCookie()) { const [p] = c.split(";"); const i = p.indexOf("="); jar.set(p.slice(0, i), p.slice(i + 1)) } }
  const ck = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ")
  if (email) {
    let r = await fetch(BASE + "/api/auth/csrf"); keep(r); const { csrfToken } = await r.json()
    r = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { cookie: ck(), "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrfToken, email, password: "test@1234", json: "true" }) }); keep(r)
  }
  return async (path) => {
    const res = await fetch(BASE + path, { headers: { cookie: ck() } })
    const type = res.headers.get("content-type") ?? ""
    return { status: res.status, type, body: type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) }
  }
}

const manager = await session("manager@seed.test")
const designer = await session("designer@seed.test")
const anon = await session(null)
const ids = Object.fromEntries((await prisma.user.findMany({ where: { email: { endsWith: "@seed.test" } }, select: { id: true, email: true } })).map((u) => [u.email.split("@")[0], u.id]))
const Q = "period=last_month&source=task"
const rowOf = (body, id) => body.employees.find((e) => e.id === id)

test("manager: per-employee metrics match the seeded records", async () => {
  const { status, body } = await manager(`/api/reports/performance?${Q}`)
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.scope, "all")

  const m = rowOf(body, ids.manager).metrics
  assert.equal(m.assigned, 7, "7 tasks assigned last month (incl. 1 cancelled)")
  assert.equal(m.eligible, 6, "cancelled excluded from the denominator")
  assert.equal(m.completedOfAssigned, 5)
  assert.equal(m.completionRate, 83.3)
  assert.equal(m.onTime, 3)
  assert.equal(m.late, 1, "Influencer shortlist: due the 7th, done the 10th")
  assert.equal(m.completedWithoutDue, 1, "a no-due completion is not counted as on time")
  assert.equal(m.onTimeRate, 75)
  assert.equal(m.overdue, 1, "Competitor audit is open past its due date")

  const d = rowOf(body, ids.designer).metrics
  assert.equal(d.completedInPeriod, 4, "includes the reopened task's first completion and the handed-over task")
  assert.equal(d.late, 1, "Carousel resize pack")
  assert.equal(d.reopened, 1)
  assert.equal(d.reopenRate, 25)
  assert.equal(d.blocked, 1)
  assert.equal(d.overdue, 1, "Logo lockups: blocked and past due")

  const nc = rowOf(body, ids["manager-nc"]).metrics
  assert.equal(nc.reassignedAway, 1, "the handed-over task is not charged to its first holder")
  assert.equal(nc.eligible, 1)
  assert.equal(nc.completionRate, 0)
})

test("company totals count each task once (handover is not double counted)", async () => {
  const { body } = await manager(`/api/reports/performance?${Q}`)
  const k = body.overview.kpis
  assert.equal(k.assigned, 13)
  assert.equal(k.completedInPeriod, 9)
  assert.equal(k.overdue, 3)
  assert.equal(k.cancelled, 1)
})

test("drill-down returns exactly the records behind a number", async () => {
  const overdue = await manager(`/api/reports/performance/items?${Q}&view=overdue`)
  assert.equal(overdue.status, 200)
  assert.deepEqual(overdue.body.items.map((i) => i.title.replace("[SEED-TASK] ", "")).sort(), ["Competitor audit", "Logo lockups", "Weekly analytics digest"])
  const late = await manager(`/api/reports/performance/items?${Q}&view=late`)
  assert.deepEqual(late.body.items.map((i) => i.title.replace("[SEED-TASK] ", "")).sort(), ["Carousel resize pack", "Influencer shortlist"])
  const paged = await manager(`/api/reports/performance/items?${Q}&view=all&pageSize=5&page=2`)
  assert.equal(paged.body.page, 2)
  assert.equal(paged.body.items.length, 5)
})

test("employee report: score is shown with its breakdown, or withheld for too little data", async () => {
  const mgr = await manager(`/api/reports/performance/employees/${ids.manager}?${Q}`)
  assert.equal(mgr.status, 200)
  assert.equal(mgr.body.score.status, "scored")
  assert.ok(mgr.body.score.components.every((c) => "basis" in c && "appliedWeight" in c))
  const nc = await manager(`/api/reports/performance/employees/${ids["manager-nc"]}?${Q}`)
  assert.equal(nc.body.score.status, "insufficient", "2 items is below the minimum sample")
})

test("employee with reports:read_own sees only themselves", async () => {
  const own = await designer(`/api/reports/performance?${Q}`)
  assert.equal(own.status, 200)
  assert.equal(own.body.scope, "own")
  assert.deepEqual(own.body.employees.map((e) => e.id), [ids.designer])
  assert.equal(own.body.options.employees.length, 0, "no employee list to pick from")
  assert.equal((await designer(`/api/reports/performance/employees/${ids.manager}?${Q}`)).status, 403)
  assert.equal((await designer(`/api/reports/performance?${Q}&employees=${ids.manager}`)).status, 403)
  assert.equal((await designer(`/api/reports/performance/items?${Q}&employees=${ids.manager}`)).status, 403)
  assert.equal((await designer(`/api/reports/performance/employees/${ids.designer}?${Q}`)).status, 200)
})

test("export needs reports:export, and respects scope", async () => {
  assert.equal((await designer(`/api/reports/performance/export?${Q}&format=csv`)).status, 403)
  assert.equal((await anon(`/api/reports/performance/export?${Q}&format=csv`)).status, 401)
  const csv = await manager(`/api/reports/performance/export?${Q}&format=csv`)
  assert.equal(csv.status, 200)
  const text = csv.body.toString("utf8")
  assert.match(text, /Seed Manager/)
  assert.match(text, /Period: /)
  const xlsx = await manager(`/api/reports/performance/export?${Q}&format=xlsx`)
  assert.equal(xlsx.status, 200)
  assert.equal(xlsx.body.subarray(0, 2).toString(), "PK", "xlsx is a zip")
  const pdf = await manager(`/api/reports/performance/export?${Q}&format=pdf&employees=${ids.designer}`)
  assert.equal(pdf.status, 200)
  assert.equal(pdf.body.subarray(0, 4).toString(), "%PDF")
})

test("task routes write history; dragging into Done does not rewrite existing completion dates", async () => {
  const send = async (method, path, json) => {
    const jar = new Map(); const keep = (r) => { for (const c of r.headers.getSetCookie()) { const [p] = c.split(";"); const i = p.indexOf("="); jar.set(p.slice(0, i), p.slice(i + 1)) } }
    const ck = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ")
    let r = await fetch(BASE + "/api/auth/csrf"); keep(r); const { csrfToken } = await r.json()
    r = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { cookie: ck(), "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrfToken, email: "manager@seed.test", password: "test@1234", json: "true" }) }); keep(r)
    const res = await fetch(BASE + path, { method, headers: { cookie: ck(), "content-type": "application/json" }, body: JSON.stringify(json) })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  const created = await send("POST", "/api/tasks", { title: "[SEED-TASK] history probe", assigneeIds: [ids.designer], dueDate: "2030-01-01" })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const id = created.body.task.id
  const done = await prisma.task.findFirst({ where: { title: "[SEED-TASK] Q4 media plan" }, select: { id: true, completedAt: true } })

  const moved = await send("PATCH", "/api/tasks/reorder", { status: "DONE", taskIds: [id, done.id] })
  assert.equal(moved.status, 200, JSON.stringify(moved.body))
  const after = await prisma.task.findUnique({ where: { id: done.id }, select: { completedAt: true } })
  assert.equal(after.completedAt.toISOString(), done.completedAt.toISOString(), "an already-done task keeps its completion date")

  const reassigned = await send("PATCH", `/api/tasks/${id}`, { assigneeIds: [ids.manager], status: "IN_PROGRESS" })
  assert.equal(reassigned.status, 200, JSON.stringify(reassigned.body))
  const events = await prisma.taskEvent.findMany({ where: { taskId: id }, orderBy: { createdAt: "asc" }, select: { type: true, userId: true } })
  const types = events.map((e) => e.type)
  for (const t of ["CREATED", "ASSIGNED", "DUE_DATE_CHANGED", "STATUS_CHANGED", "COMPLETED", "REOPENED", "UNASSIGNED"]) assert.ok(types.includes(t), `missing ${t}: ${types}`)
  assert.ok(events.some((e) => e.type === "UNASSIGNED" && e.userId === ids.designer))
  assert.ok(events.some((e) => e.type === "ASSIGNED" && e.userId === ids.manager))
  await prisma.task.delete({ where: { id } })
})

test("unauthenticated and unknown filters are refused", async () => {
  assert.equal((await anon(`/api/reports/performance?${Q}`)).status, 401)
  assert.equal((await manager(`/api/reports/performance?period=yesterdayish`)).status, 422)
  await prisma.$disconnect()
})
