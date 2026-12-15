/**
 * Dashboard, project page, task/to-do ↔ post links, post timeline, removed routes and
 * the user-data leak fix — end to end against a RUNNING app and the dev seed.
 *
 *   npm run db:seed && npm run db:seed:dev && npm run dev
 *   npm run test:ops:api              (BASE_URL defaults to http://localhost:3000)
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { PrismaClient } from "@prisma/client"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const prisma = new PrismaClient()
const TAG = `[E2E-OPS] ${Date.now()}`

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
      let body = null
      try { body = JSON.parse(text) } catch { body = text }
      // `next dev` (Turbopack) sometimes answers an API route with its HTML error page
      // while recompiling. A real API failure is JSON; retry only the HTML case.
      const devCompileHiccup = res.status >= 404 && typeof body === "string" && text.startsWith("<!DOCTYPE")
      if (devCompileHiccup && attempt < 3) { await new Promise((r) => setTimeout(r, 1500)); continue }
      return { status: res.status, body, text }
    }
  }
}

const admin = await session("admin@gmail.com", "admin@123")
const manager = await session("manager@seed.test")
const designer = await session("designer@seed.test")
const anon = await session(null)
const users = Object.fromEntries((await prisma.user.findMany({ where: { email: { endsWith: "@seed.test" } }, select: { id: true, email: true } })).map((u) => [u.email.split("@")[0], u.id]))
const projects = await prisma.project.findMany({ where: { name: { startsWith: "[SEED]" } }, select: { id: true, name: true, isActive: true } })
const acme = projects.find((p) => p.name.includes("Acme") && p.isActive)
const bloom = projects.find((p) => p.name.includes("Bloom"))
const archived = projects.find((p) => !p.isActive)
const created = { tasks: [], todos: [], personal: [] }

after(async () => {
  await prisma.task.deleteMany({ where: { id: { in: created.tasks } } })
  await prisma.dailyTodo.deleteMany({ where: { id: { in: created.todos } } })
  await prisma.personalTodo.deleteMany({ where: { id: { in: created.personal } } })
  await prisma.$disconnect()
})

test("dashboard: company / own scopes, project filter, and project access", async () => {
  const a = await admin("/api/dashboard/overview")
  assert.equal(a.status, 200)
  assert.equal(a.body.scope, "company")
  assert.ok(a.body.business, "company view shows the business overview")
  assert.ok(a.body.workload, "and team workload")
  const total = await prisma.task.count({ where: { status: { not: "CANCELLED" } } })
  assert.equal(a.body.tasks.total, total, "company task total equals the database")

  const d = await designer("/api/dashboard/overview")
  assert.equal(d.body.scope, "own")
  assert.equal(d.body.business, null, "an employee never gets company figures")
  assert.equal(d.body.workload, null)
  const mine = await prisma.task.count({ where: { status: { not: "CANCELLED" }, assignees: { some: { id: users.designer } } } })
  assert.equal(d.body.tasks.total, mine, "own view counts only the designer's tasks")

  const f = await admin(`/api/dashboard/overview?project=${acme.id}`)
  assert.equal(f.body.selectedProject.id, acme.id)
  const inAcme = await prisma.task.count({ where: { status: { not: "CANCELLED" }, OR: [{ projectId: acme.id }, { post: { projectId: acme.id } }] } })
  assert.equal(f.body.tasks.total, inAcme, "selecting a project narrows every widget to it")
  assert.equal(f.body.posts.total, await prisma.post.count({ where: { projectId: acme.id, status: { not: "CANCELLED" } } }))

  assert.equal((await designer(`/api/dashboard/overview?project=${archived.id}`)).status, 403, "a project you can't see is refused")
  assert.equal((await anon("/api/dashboard/overview")).status, 401)
})

test("project page: overview counts, sorted/paged lists, activity and files", async () => {
  const o = await admin(`/api/projects/${acme.id}/overview`)
  assert.equal(o.status, 200)
  assert.equal(o.body.tasks.total + o.body.tasks.cancelled, await prisma.task.count({ where: { OR: [{ projectId: acme.id }, { post: { projectId: acme.id } }] } }))
  assert.ok(o.body.team.some((m) => m.projectRole === "Project manager"))

  const t = await admin(`/api/tasks?projectId=${acme.id}&limit=3&page=1&sort=dueDate&dir=desc`)
  assert.equal(t.body.tasks.length, 3)
  const dues = t.body.tasks.map((x) => x.dueDate).filter(Boolean)
  assert.deepEqual(dues, [...dues].sort().reverse(), "tasks sorted by due date, newest first, on the server")

  const p = await admin(`/api/posts?projectId=${acme.id}&format=paginated&page=2&limit=5&sort=title&dir=asc`)
  assert.equal(p.body.pagination.page, 2)
  assert.equal(p.body.data.length, 5)

  const act = await admin(`/api/projects/${acme.id}/activity?limit=5`)
  assert.equal(act.status, 200)
  assert.ok(act.body.items.length <= 5)
  if (act.body.nextBefore) {
    const next = await admin(`/api/projects/${acme.id}/activity?limit=5&before=${encodeURIComponent(act.body.nextBefore)}`)
    assert.ok(next.body.items.every((i) => new Date(i.at) < new Date(act.body.nextBefore)), "the next page is strictly older")
  }
  assert.equal((await admin(`/api/projects/${acme.id}/files?page=1`)).status, 200)
})

test("task ↔ post: link, visibility check, and the post's timeline shows the work", async () => {
  const post = await prisma.post.findFirst({ where: { projectId: acme.id, status: "SUBMITTED" }, select: { id: true } })
  const mk = await admin("/api/tasks", { method: "POST", json: { title: `${TAG} caption`, postId: post.id, assigneeIds: [users.designer] } })
  assert.equal(mk.status, 201, JSON.stringify(mk.body))
  created.tasks.push(mk.body.task.id)
  assert.equal(mk.body.task.postId, post.id)
  assert.equal(mk.body.task.projectId, acme.id, "the task follows its post's project")

  const tl = await admin(`/api/posts/${post.id}/timeline`)
  assert.equal(tl.status, 200)
  assert.equal(tl.body.items.filter((i) => i.category === "created").length, 1, "the post's creation is on the timeline once")
  assert.ok(tl.body.items.some((i) => i.category === "task" && i.title === "Related task created"))
  const times = tl.body.items.map((i) => i.at)
  assert.deepEqual(times, [...times].sort(), "oldest first")
})

test("planned publish date changes are recorded with before/after values", async () => {
  const post = await prisma.post.findFirst({ where: { projectId: acme.id, status: "DRAFT" }, select: { id: true, scheduledAt: true } })
  // A date that is certainly different from whatever is set now (an unchanged date is,
  // correctly, not an event).
  const base = post.scheduledAt ? post.scheduledAt.getTime() : Date.now()
  const when = new Date(base + 3 * 86_400_000); when.setUTCSeconds(0, 0)
  const started = new Date()
  const r = await admin(`/api/posts/${post.id}/schedule`, { method: "PATCH", json: { scheduledAt: when.toISOString() } })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.scheduled, false, "a draft gets a planned date, it is not scheduled")
  const ev = await prisma.postEvent.findFirst({ where: { postId: post.id, type: "PLANNED_DATE_CHANGED", createdAt: { gte: started } }, orderBy: { createdAt: "desc" } })
  assert.ok(ev, "the change was recorded")
  assert.equal(ev.toValue, when.toISOString())
  assert.equal(ev.fromValue, post.scheduledAt ? post.scheduledAt.toISOString() : null)
  const tl = await admin(`/api/posts/${post.id}/timeline`)
  assert.ok(tl.body.items.some((i) => i.title === "Planned publish date changed"))
  await prisma.post.update({ where: { id: post.id }, data: { scheduledAt: post.scheduledAt } })
  await prisma.postEvent.delete({ where: { id: ev.id } })
})

test("to-dos link to posts; you can't link to a post you can't see; personal ones stay private", async () => {
  const visible = await prisma.post.findFirst({ where: { projectId: acme.id }, select: { id: true } })
  const hidden = await prisma.post.findFirst({ where: { projectId: archived.id }, select: { id: true } })

  const ok = await designer("/api/todos", { method: "POST", json: { title: `${TAG} hashtags`, postId: visible.id } })
  assert.equal(ok.status, 201, JSON.stringify(ok.body))
  created.todos.push(ok.body.todo.id)
  assert.equal(ok.body.todo.post.id, visible.id)

  assert.equal((await designer("/api/todos", { method: "POST", json: { title: `${TAG} x`, postId: hidden.id } })).status, 422)
  assert.equal((await designer("/api/tasks", { method: "POST", json: { title: `${TAG} x`, postId: hidden.id } })).status, 403, "no tasks:create")

  // Personal to-dos need personal_todos:read (the seed designer role doesn't have it).
  const mine = await admin("/api/personal-todos", { method: "POST", json: { title: `${TAG} private`, postId: visible.id } })
  assert.equal(mine.status, 201, JSON.stringify(mine.body))
  created.personal.push(mine.body.item?.id ?? mine.body.todo?.id ?? mine.body.id)

  const asOwner = await admin(`/api/posts/${visible.id}/todos`)
  assert.ok(asOwner.body.personal.some((t) => t.title.endsWith("private")), "the owner sees their personal to-do on the post")
  assert.ok(asOwner.body.daily.some((t) => t.title.endsWith("hashtags")), "team to-dos show to someone with todos:read / admin")
  const asDesigner = await designer(`/api/posts/${visible.id}/todos`)
  assert.equal(asDesigner.status, 200)
  assert.ok(!asDesigner.body.personal.some((t) => t.title.endsWith("private")), "someone else's personal to-do never shows")
  assert.ok(asDesigner.body.daily.every((t) => t.user.id === users.designer), "without todos:read you see only your own daily to-dos")

  const opts = await designer(`/api/posts/options?search=${encodeURIComponent("Archived")}`)
  assert.ok(!opts.body.posts.some((p) => p.project.id === archived.id), "the picker never offers posts you can't see")
})

test("moving a post to another project carries its tasks along", async () => {
  const post = await prisma.post.findFirst({ where: { projectId: acme.id, status: "DRAFT" }, select: { id: true } })
  const mk = await admin("/api/tasks", { method: "POST", json: { title: `${TAG} move`, postId: post.id } })
  created.tasks.push(mk.body.task.id)
  const r = await admin(`/api/posts/${post.id}`, { method: "PUT", json: { projectId: bloom.id } })
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300))
  const task = await prisma.task.findUnique({ where: { id: mk.body.task.id }, select: { projectId: true } })
  assert.equal(task.projectId, bloom.id)
  await admin(`/api/posts/${post.id}`, { method: "PUT", json: { projectId: acme.id } })
  assert.equal((await prisma.task.findUnique({ where: { id: mk.body.task.id }, select: { projectId: true } })).projectId, acme.id)
})

test("removed import/export endpoints are gone; Export Link stays", async () => {
  assert.equal((await admin("/api/posts/bulk/sample")).status, 404)
  // "bulk" now falls through to /api/posts/[id], which has no POST: 405, still no import.
  assert.ok([404, 405].includes((await admin("/api/posts/bulk", { method: "POST", json: {} })).status))
  assert.equal((await admin(`/api/projects/${acme.id}/catalog/2026/11`)).status, 404)
  assert.notEqual((await admin(`/api/projects/${acme.id}/export-link`)).status, 404)
})

test("no API returns password hashes or HR details of other people", async () => {
  const post = await prisma.post.findFirst({ where: { projectId: acme.id }, select: { id: true } })
  for (const path of [`/api/projects/${acme.id}`, "/api/projects", `/api/posts?projectId=${acme.id}`, `/api/posts/${post.id}`, `/api/posts/${post.id}/comments`, "/api/tasks?limit=50", "/api/dashboard/overview", `/api/projects/${acme.id}/overview`]) {
    const r = await manager(path)
    for (const key of ["password", "aadhaarNumber", "bankAccountNumber", "currentSalary", "panNumber", "passwordChangedAt"]) {
      assert.ok(!r.text.includes(`"${key}"`), `${path} leaks ${key}`)
    }
  }
})
