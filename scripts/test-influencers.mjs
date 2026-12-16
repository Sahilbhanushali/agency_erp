/**
 * Influencer Management end to end against a RUNNING app and the dev seed: permissions
 * (incl. hidden contact details), directory filters, CSV import with preview and
 * de-duplication, collaborations linked to campaigns/posts, and audited deletes.
 *
 *   npm run dev
 *   npm run test:influencers:api      (BASE_URL defaults to http://localhost:3000)
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { PrismaClient } from "@prisma/client"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const prisma = new PrismaClient()
const RUN = Date.now().toString(36)
const H = (s) => `e2e${RUN}_${s}`.slice(0, 30) // Instagram-shaped test handles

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
      const devCompileHiccup = res.status >= 404 && typeof body === "string" && text.startsWith("<!DOCTYPE")
      if (devCompileHiccup && attempt < 3) { await new Promise((r) => setTimeout(r, 1500)); continue }
      return { status: res.status, body }
    }
  }
}

const admin = await session("admin@gmail.com", "admin@123")
assert.equal((await admin("/api/permissions/sync", { method: "POST" })).status, 200, "permission catalog synced")

async function roleWith(name, permissionNames) {
  const perms = await prisma.permission.findMany({ where: { name: { in: permissionNames } }, select: { id: true } })
  assert.equal(perms.length, permissionNames.length, `all of ${permissionNames} exist`)
  const role = await prisma.role.upsert({ where: { name }, create: { name }, update: {}, select: { id: true } })
  await prisma.rolePermission.deleteMany({ where: { roleId: role.id } })
  await prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) })
  return role.id
}
async function account(email, name, roleId) {
  const { password } = await prisma.user.findUniqueOrThrow({ where: { email: "designer@seed.test" }, select: { password: true } })
  return prisma.user.upsert({ where: { email }, create: { email, name, password, roleId, isActive: true }, update: { roleId, isActive: true, password }, select: { id: true } })
}
await account("e2e-infl-browser@seed.test", "E2E Influencer Browser", await roleWith("[E2E] Influencer browser", ["dashboard:read", "influencers:read"]))
await account("e2e-infl-none@seed.test", "E2E No Influencers", await roleWith("[E2E] No influencers", ["dashboard:read"]))
const browser = await session("e2e-infl-browser@seed.test")
const outsider = await session("e2e-infl-none@seed.test")
const anon = await session(null)

after(async () => {
  await prisma.influencer.deleteMany({ where: { handle: { startsWith: `e2e${RUN}` } } })
  await prisma.influencer.deleteMany({ where: { name: { startsWith: `[E2E-INF ${RUN}]` } } })
  await prisma.$disconnect()
})

test("access: anonymous 401, no permission 403, contact details hidden without reveal", async () => {
  assert.equal((await anon("/api/influencers")).status, 401)
  assert.equal((await outsider("/api/influencers")).status, 403)
  const mk = await admin("/api/influencers", { method: "POST", json: { name: `[E2E-INF ${RUN}] Asha`, handle: `@${H("asha")}`, followers: 54800, phone: "+91 98200 00000", email: "Asha@Example.com", status: "CONTACTED" } })
  assert.equal(mk.status, 201, JSON.stringify(mk.body))
  assert.equal(mk.body.handle, H("asha"), "handle stored lower-case without @")
  assert.equal(mk.body.email, "asha@example.com")

  const seen = await browser(`/api/influencers/${mk.body.id}`)
  assert.equal(seen.status, 200)
  assert.equal(seen.body.canReveal, false)
  assert.equal(seen.body.influencer.phone, undefined, "no phone without influencers:reveal")
  assert.equal(seen.body.influencer.email, undefined)
  assert.equal(seen.body.influencer.hasPhone, true, "but they can tell it is on file")
  const list = await browser(`/api/influencers?q=${H("asha")}`)
  assert.ok(!JSON.stringify(list.body).includes("98200"), "nor in the list")
  assert.equal((await browser(`/api/influencers/${mk.body.id}`, { method: "PATCH", json: { status: "IN_TALKS" } })).status, 403, "read-only can't edit")
  assert.equal((await browser("/api/influencers", { method: "POST", json: { name: "x" } })).status, 403)
})

test("directory: validation, duplicates, filters, sort, status counts, pagination", async () => {
  assert.equal((await admin("/api/influencers", { method: "POST", json: { name: "" } })).status, 422)
  assert.equal((await admin("/api/influencers", { method: "POST", json: { name: "x", handle: "bad handle!" } })).status, 422)
  const dup = await admin("/api/influencers", { method: "POST", json: { name: "Other", handle: H("asha") } })
  assert.equal(dup.status, 409, "one person per Instagram username")

  for (const [s, f, st] of [["big", 650000, "IN_TALKS"], ["mid", 72000, "NO_RESPONSE"], ["nano", 4000, "NO_RESPONSE"]]) {
    assert.equal((await admin("/api/influencers", { method: "POST", json: { name: `[E2E-INF ${RUN}] ${s}`, handle: H(s), followers: f, status: st, location: "Pune" } })).status, 201)
  }
  const all = await admin(`/api/influencers?q=${encodeURIComponent(`[E2E-INF ${RUN}]`)}&pageSize=2&page=1`)
  assert.equal(all.body.total, 4)
  assert.equal(all.body.items.length, 2, "paged on the server")
  assert.deepEqual(all.body.items.map((i) => i.followers), [650000, 72000], "most followers first")
  assert.equal(all.body.statusCounts.NO_RESPONSE, 2)
  const noResp = await admin(`/api/influencers?q=${encodeURIComponent(`[E2E-INF ${RUN}]`)}&status=NO_RESPONSE`)
  assert.equal(noResp.body.total, 2)
  assert.equal(noResp.body.statusCounts.CONTACTED, 1, "status counts ignore the status filter")
  const mid = await admin(`/api/influencers?q=${encodeURIComponent(`[E2E-INF ${RUN}]`)}&reach=mid`)
  assert.deepEqual(mid.body.items.map((i) => i.handle), [H("mid"), H("asha")], "50K–100K reach, most followers first")
  assert.equal((await admin("/api/influencers?reach=giant")).status, 400)
})

test("import: preview changes nothing, then adds, merges repeats, fills blanks, never overwrites", async () => {
  const csv = [
    "    ,Followers,INSTAGRAM LINK,Phone no.,Location,Email,Content Category / Niche,Potential to be in Real estate reel,Budget",
    `New One,12.5k,https://www.instagram.com/${H("new1")}/?igsh=x,9000000001,Mumbai,-,Lifestyle,YES,12K For Full day`,
    `New One again,12.5k,https://www.instagram.com/${H("new1")}/,,,,Travel,,No Response`,
    `Asha changed,99k,https://www.instagram.com/${H("asha")}/,,Delhi,,Beauty,,`,
    ",,,,,,,,High Follower segment",
  ].join("\n")
  const before = await prisma.influencer.count()
  const dry = await admin("/api/influencers/import", { method: "POST", json: { source: "csv", csv } })
  assert.equal(dry.status, 200, JSON.stringify(dry.body))
  assert.equal(dry.body.dryRun, true)
  assert.equal(dry.body.create, 1)
  assert.equal(dry.body.update, 1, "existing Asha gets her empty fields filled")
  assert.equal(dry.body.mergedInFile, 1)
  assert.equal(dry.body.skipped.length, 1)
  assert.equal(await prisma.influencer.count(), before, "a preview writes nothing")

  const go = await admin("/api/influencers/import", { method: "POST", json: { source: "csv", csv, dryRun: false } })
  assert.equal(go.status, 200, JSON.stringify(go.body))
  const n1 = await prisma.influencer.findUnique({ where: { handle: H("new1") } })
  assert.equal(n1.followers, 12500)
  assert.equal(n1.realEstateFit, "YES")
  assert.equal(n1.rateNote, "12K For Full day")
  assert.match(n1.notes, /No Response/, "the repeat row's remarks are kept")
  const asha = await prisma.influencer.findUnique({ where: { handle: H("asha") } })
  assert.equal(asha.name, `[E2E-INF ${RUN}] Asha`, "names edited in the app are not overwritten")
  assert.equal(asha.followers, 54800, "nor are follower counts")
  assert.equal(asha.location, "Delhi", "empty fields are filled")

  const again = await admin("/api/influencers/import", { method: "POST", json: { source: "csv", csv } })
  assert.equal(again.body.create, 0, "importing twice adds nobody")
  assert.equal(again.body.update, 0)
  assert.ok(await prisma.auditLog.count({ where: { entityType: "INFLUENCER_IMPORT", createdAt: { gte: new Date(Date.now() - 60_000) } } }) >= 1, "imports are audited")

  assert.equal((await admin("/api/influencers/import", { method: "POST", json: { source: "sheet", url: "http://169.254.169.254/latest" } })).status, 422, "only Google Sheets links are fetched")
  assert.equal((await admin("/api/influencers/import", { method: "POST", json: { source: "csv", csv: "Followers,Email\n1k,a@b.co" } })).status, 422, "a sheet with no name column is refused")
  assert.equal((await browser("/api/influencers/import", { method: "POST", json: { source: "csv", csv } })).status, 403)
})

test("collaborations: linked to a campaign (client follows), post must match, status moves the pipeline", async () => {
  const inf = await prisma.influencer.findUnique({ where: { handle: H("big") }, select: { id: true } })
  const project = await prisma.project.findFirst({ where: { name: { startsWith: "[SEED]" }, clientId: { not: null }, isActive: true, posts: { some: {} } }, select: { id: true, clientId: true, posts: { select: { id: true }, take: 1 } } })
  const otherPost = await prisma.post.findFirst({ where: { projectId: { not: project.id } }, select: { id: true } })

  const bad = await admin(`/api/influencers/${inf.id}/collaborations`, { method: "POST", json: { title: "x", projectId: project.id, postId: otherPost.id } })
  assert.equal(bad.status, 422, "a post from another campaign is refused")
  const mk = await admin(`/api/influencers/${inf.id}/collaborations`, { method: "POST", json: { title: "Site visit reel", projectId: project.id, postId: project.posts[0].id, fee: 12000, dueDate: "2026-12-30", status: "CONFIRMED" } })
  assert.equal(mk.status, 201, JSON.stringify(mk.body))
  assert.equal(mk.body.client.id, project.clientId, "the client comes from the campaign")
  assert.equal(mk.body.fee, "12000")
  assert.equal((await prisma.influencer.findUnique({ where: { id: inf.id } })).status, "ONBOARDED", "a confirmed collaboration onboards them")

  const ed = await admin(`/api/influencers/${inf.id}/collaborations/${mk.body.id}`, { method: "PATCH", json: { status: "PUBLISHED", projectId: null, postId: null } })
  assert.equal(ed.status, 200, JSON.stringify(ed.body))
  assert.equal(ed.body.client, null, "unlinking the campaign clears the client")
  assert.equal((await admin(`/api/influencers/${inf.id}`)).body.influencer.collaborations.length, 1)
  assert.equal((await browser(`/api/influencers/${inf.id}/collaborations/${mk.body.id}`, { method: "DELETE" })).status, 403)
  assert.equal((await admin(`/api/influencers/${inf.id}/collaborations/${mk.body.id}`, { method: "DELETE" })).status, 200)
  assert.equal(await prisma.auditLog.count({ where: { entityType: "INFLUENCER_COLLABORATION", entityId: mk.body.id } }), 1)
})

test("delete: removes the influencer and their collaborations; audited", async () => {
  const inf = await prisma.influencer.findUnique({ where: { handle: H("nano") }, select: { id: true } })
  await admin(`/api/influencers/${inf.id}/collaborations`, { method: "POST", json: { title: "Story" } })
  assert.equal((await admin(`/api/influencers/${inf.id}`, { method: "DELETE" })).status, 200)
  assert.equal(await prisma.influencerCollaboration.count({ where: { influencerId: inf.id } }), 0)
  assert.equal(await prisma.auditLog.count({ where: { entityType: "INFLUENCER", entityId: inf.id } }), 1)
  assert.equal((await admin(`/api/influencers/${inf.id}`)).status, 404)
})
