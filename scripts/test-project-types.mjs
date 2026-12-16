/**
 * One-time clients and non-social projects (website, logo, performance marketing) against
 * a RUNNING app and the dev seed. Cleans up everything it creates.
 *
 *   npm run dev
 *   npm run test:project-types:api     (BASE_URL defaults to http://localhost:3000)
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { PrismaClient } from "@prisma/client"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const prisma = new PrismaClient()
const TAG = `[E2E-PT ${Date.now().toString(36)}]`

async function session(email, password = "test@1234") {
  const jar = new Map()
  const keep = (r) => { for (const c of r.headers.getSetCookie()) { const [p] = c.split(";"); const i = p.indexOf("="); jar.set(p.slice(0, i), p.slice(i + 1)) } }
  const ck = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ")
  let r = await fetch(BASE + "/api/auth/csrf"); keep(r); const { csrfToken } = await r.json()
  r = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { cookie: ck(), "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrfToken, email, password, json: "true" }) }); keep(r)
  return async (path, { method = "GET", form, json } = {}) => {
    for (let attempt = 0; ; attempt++) {
      const body = form ? (() => { const f = new FormData(); for (const [k, v] of Object.entries(form)) f.append(k, v); return f })() : json ? JSON.stringify(json) : undefined
      const res = await fetch(BASE + path, { method, headers: { cookie: ck(), ...(json ? { "content-type": "application/json" } : {}) }, body })
      const text = await res.text()
      let out; try { out = JSON.parse(text) } catch { out = text }
      if (res.status >= 404 && typeof out === "string" && text.startsWith("<!DOCTYPE") && attempt < 3) { await new Promise((r) => setTimeout(r, 1500)); continue }
      return { status: res.status, body: out }
    }
  }
}

const admin = await session("admin@gmail.com", "admin@123")
const designer = await session("designer@seed.test")
const lead = await prisma.user.findFirst({ where: { isActive: true, role: { name: "Team Lead" } }, select: { id: true } })
  ?? await prisma.user.findFirstOrThrow({ where: { email: "designer@seed.test" }, select: { id: true } })

after(async () => {
  const clients = await prisma.client.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } })
  const projects = await prisma.project.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } })
  const ids = projects.map((p) => p.id)
  // Activity rows reference the project without a cascade; the app's own DELETE clears them too.
  await prisma.userActivity.deleteMany({ where: { projectId: { in: ids } } })
  await prisma.projectStrategy.deleteMany({ where: { projectId: { in: ids } } })
  await prisma.project.deleteMany({ where: { id: { in: ids } } })
  await prisma.client.deleteMany({ where: { id: { in: clients.map((c) => c.id) } } })
  await prisma.$disconnect()
})

let clientId, projectId

test("a client can be a one-time engagement, and the list filters by it", async () => {
  const bad = await admin("/api/clients", { method: "POST", form: { name: `${TAG} Bad`, email: "x@example.com", engagement: "FOREVER" } })
  assert.equal(bad.status, 422)
  const mk = await admin("/api/clients", { method: "POST", form: { name: `${TAG} Logo client`, email: "logo@example.com", engagement: "ONE_TIME" } })
  assert.equal(mk.status, 200, JSON.stringify(mk.body))
  assert.equal(mk.body.engagement, "ONE_TIME")
  clientId = mk.body.id
  const ret = await admin("/api/clients", { method: "POST", form: { name: `${TAG} Retainer client`, email: "ret@example.com" } })
  assert.equal(ret.body.engagement, "RETAINER", "retainer is the default")

  const oneTime = await admin(`/api/clients?page=1&search=${encodeURIComponent(TAG)}&engagement=ONE_TIME`)
  assert.deepEqual(oneTime.body.items.map((c) => c.name), [`${TAG} Logo client`])
  assert.equal((await admin("/api/clients?page=1&engagement=WHATEVER")).status, 422)

  // Editing without the field (an older form) keeps it.
  const ed = await admin(`/api/clients/${clientId}`, { method: "PUT", form: { name: `${TAG} Logo client`, email: "logo@example.com" } })
  assert.equal(ed.status, 200, JSON.stringify(ed.body))
  assert.equal((await prisma.client.findUnique({ where: { id: clientId } })).engagement, "ONE_TIME")
})

test("a website project needs no post targets and gets no monthly strategy", async () => {
  const base = { name: `${TAG} Website build`, clientId, startDate: "2026-12-16", assignedUserIds: JSON.stringify([String(lead.id)]) }
  assert.equal((await admin("/api/projects", { method: "POST", form: { ...base, type: "SPACESHIP" } })).status, 422)
  assert.equal((await admin("/api/projects", { method: "POST", form: { ...base, type: "WEBSITE", budget: "-5" } })).status, 422)

  const mk = await admin("/api/projects", { method: "POST", form: { ...base, type: "WEBSITE", budget: "45000", postTypes: JSON.stringify({ REEL: 4 }) } })
  assert.equal(mk.status, 200, JSON.stringify(mk.body))
  projectId = mk.body.id
  const row = await prisma.project.findUnique({ where: { id: projectId }, select: { type: true, budget: true, postTypes: true, _count: { select: { strategies: true } } } })
  assert.equal(row.type, "WEBSITE")
  assert.equal(row.budget.toString(), "45000")
  assert.deepEqual(row.postTypes, {}, "post targets are ignored for a website")
  assert.equal(row._count.strategies, 0, "no 50-year monthly strategy rows")

  const ov = await admin(`/api/projects/${projectId}/overview`)
  assert.equal(ov.status, 200)
  assert.equal(ov.body.project.type, "WEBSITE")
  assert.equal(ov.body.project.budget, "45000", "people who can edit see the price")
})

test("editing keeps the type when not sent and can switch a project to social media", async () => {
  const base = { name: `${TAG} Website build`, clientId, startDate: "2026-12-16", isActive: "true", assignedUserIds: JSON.stringify([String(lead.id)]) }
  const keep = await admin(`/api/projects/${projectId}`, { method: "PUT", form: { ...base, month: "12", year: "2026", postTypes: JSON.stringify({ REEL: 2 }) } })
  assert.equal(keep.status, 200, JSON.stringify(keep.body))
  let row = await prisma.project.findUnique({ where: { id: projectId }, select: { type: true, budget: true, _count: { select: { strategies: true } } } })
  assert.equal(row.type, "WEBSITE", "type kept when the form doesn't send it")
  assert.equal(row.budget.toString(), "45000", "budget kept when not sent")
  assert.equal(row._count.strategies, 0, "a website still gets no monthly strategy")

  const sw = await admin(`/api/projects/${projectId}`, { method: "PUT", form: { ...base, type: "SOCIAL_MEDIA", budget: "", month: "12", year: "2026", postTypes: JSON.stringify({ REEL: 2 }) } })
  assert.equal(sw.status, 200, JSON.stringify(sw.body))
  row = await prisma.project.findUnique({ where: { id: projectId }, select: { type: true, budget: true, postTypes: true, _count: { select: { strategies: true } } } })
  assert.equal(row.type, "SOCIAL_MEDIA")
  assert.equal(row.budget, null, "a blank budget clears it")
  assert.deepEqual(row.postTypes, { REEL: 2 })
  assert.equal(row._count.strategies, 1, "now it plans that month")
})

test("existing social projects are unchanged by default", async () => {
  const seeded = await prisma.project.findFirst({ where: { name: { startsWith: "[SEED]" } }, select: { type: true } })
  assert.equal(seeded.type, "SOCIAL_MEDIA")
  assert.ok([403, 404].includes((await designer("/api/projects", { method: "POST", form: { name: "x", clientId, startDate: "2026-12-16", type: "WEBSITE" } })).status))
})
