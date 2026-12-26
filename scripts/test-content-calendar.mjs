/**
 * End-to-end tests for the content calendar, against a RUNNING app and the local seed data.
 * Builds a synthetic planning workbook in memory (no real client content), imports it into a
 * throwaway project, and exercises the planner API, the rule gate on approval and scoping.
 *
 *   npm run dev                                   # in another terminal
 *   npm run test:content-calendar:api             # BASE_URL defaults to http://localhost:3000
 *
 * Refuses to run against anything but a local database; removes everything it creates.
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { PrismaClient } from "@prisma/client"
import ExcelJS from "exceljs"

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

const TAG = "[CC-TEST]"
const prisma = new PrismaClient()
const started = new Date()

class Session {
  cookies = new Map()
  store(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";")
      const i = pair.indexOf("=")
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1))
    }
  }
  async req(path, { method = "GET", json, form, multipart } = {}) {
    const res = await fetch(BASE + path, {
      method,
      redirect: "manual",
      headers: {
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(json ? { "content-type": "application/json" } : {}),
        ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body: json ? JSON.stringify(json) : form ? new URLSearchParams(form) : multipart,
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

const anon = new Session()
const manager = await signIn("manager@seed.test")
const designer = await signIn("designer@seed.test")
const managerUser = await prisma.user.findUnique({ where: { email: "manager@seed.test" }, select: { id: true } })
const designerUser = await prisma.user.findUnique({ where: { email: "designer@seed.test" }, select: { id: true } })
const seed = await prisma.project.findFirst({ where: { name: { startsWith: "[SEED] Acme" } }, select: { clientId: true } })
assert.ok(seed, "seed project missing — run npm run db:seed:dev")

const project = await prisma.project.create({
  data: { name: `${TAG} Calendar`, type: "SOCIAL_MEDIA", clientId: seed.clientId, managerId: managerUser.id, startDate: new Date() },
  select: { id: true },
})
const P = `/api/projects/${project.id}/content`

after(async () => {
  const posts = await prisma.post.findMany({ where: { projectId: project.id }, select: { id: true } })
  for (const { id } of posts) {
    const res = await manager.req(`/api/posts/${id}`, { method: "DELETE" })
    if (res.status !== 200) console.warn(`cleanup: could not delete post ${id} (${res.status})`)
  }
  await prisma.project.delete({ where: { id: project.id } }).catch((e) => console.warn("cleanup: project", e.message))
  await prisma.auditLog.deleteMany({ where: { entityId: project.id, createdAt: { gte: started } } })
  await prisma.$disconnect()
})

/** A small workbook shaped like an agency planning sheet — invented content only. */
async function workbook() {
  const wb = new ExcelJS.Workbook()
  const cal = wb.addWorksheet("Calendar")
  cal.addRow(["Date", "Format", "Visual direction", "Post title and reference links", "Hook (line 1)", "Slide / content outline"])
  cal.addRow([new Date(Date.UTC(2031, 2, 3)), "Carousel", "Flat lay, warm light", `${TAG} Five pantry swaps https://example.com/ref`, "Your pantry is lying to you", "1 Hook | 2 Swap one | 3 Swap two | Last: CTA"])
  cal.addRow(["5 Mar 2031", "Static", "Single product on white", `${TAG} Launch teaser`, "Something new on [DATE]", "One line"])
  cal.addRow(["2031-03-09", "Carousel", "", `${TAG} Myths we hear`, "Three myths", "1 | 2 | 3"])
  const rules = wb.addWorksheet("Rules & Gates")
  rules.addRow(["Rule", "What it means"])
  rules.addRow([`${TAG} No health claims`, "Never say a product cures anything"])
  rules.addRow([`${TAG} Price checked`, "Every price matches the current list"])
  const src = wb.addWorksheet("Trends & Updates")
  src.addRow(["Type", "Item", "Used in post", "Source / status"])
  src.addRow(["Stat", `${TAG} 40% of shoppers read labels`, "Mar 3", "Example survey 2030 — recheck"])
  const ideas = wb.addWorksheet("Parked Ideas")
  ideas.addRow([`${TAG} Behind the counter`])
  ideas.addRow([`${TAG} Customer of the month`])
  return Buffer.from(await wb.xlsx.writeBuffer())
}
const file = await workbook()
const upload = (s, dry) => {
  const fd = new FormData()
  fd.append("file", new Blob([file], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "plan.xlsx")
  return s.req(`${P}/calendar/import${dry ? "?dryRun=1" : ""}`, { method: "POST", multipart: fd })
}
const calendar = (s = manager) => s.req(`${P}/calendar?from=2031-02-24&to=2031-04-06`)

// ── Access ───────────────────────────────────────────────────────────────────────
test("signed-out and out-of-scope callers are refused", async () => {
  assert.equal((await anon.req(`${P}/calendar?from=2031-03-01&to=2031-03-31`)).status, 401)
  assert.equal((await anon.req(`${P}/rules`)).status, 401)
  // The designer is not on this project and has no posts in it: it does not exist for them.
  assert.equal((await calendar(designer)).status, 404)
  // No posts:create at all, so the permission check answers first.
  assert.equal((await upload(designer, true)).status, 403)
})

test("bad input is rejected", async () => {
  assert.equal((await manager.req(`${P}/calendar?from=2031-01-01&to=2031-12-31`)).status, 422, "range over 186 days")
  assert.equal((await manager.req(`${P}/calendar`, { method: "POST", json: { title: "", type: "CAROUSEL" } })).status, 422)
  const fd = new FormData()
  fd.append("file", new Blob(["Date,Format\n"], { type: "text/csv" }), "plan.csv")
  assert.equal((await manager.req(`${P}/calendar/import`, { method: "POST", multipart: fd })).status, 415, "non-xlsx refused")

  // Sheet links: only Google Sheets / Drive links, never an arbitrary URL fetched by the server.
  for (const url of [
    "https://example.com/plan.xlsx",
    "http://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit",
    "https://docs.google.com.evil.test/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit",
    "https://docs.google.com/spreadsheets/d/../../etc/edit",
    "http://127.0.0.1:3306/",
  ]) {
    const link = new FormData()
    link.append("url", url)
    const res = await manager.req(`${P}/calendar/import?dryRun=1`, { method: "POST", multipart: link })
    assert.equal(res.status, 422, url)
    assert.match(res.body.error, /Google Sheets or Google Drive link/, url)
  }
})

// ── Import ───────────────────────────────────────────────────────────────────────
test("dry run previews without writing; import creates; re-import skips", async () => {
  const dry = await upload(manager, true)
  assert.equal(dry.status, 200, JSON.stringify(dry.body))
  assert.equal(dry.body.posts.length, 3)
  assert.deepEqual(dry.body.posts.map((p) => p.date), ["2031-03-03", "2031-03-05", "2031-03-09"])
  assert.deepEqual(dry.body.posts.map((p) => p.type), ["CAROUSEL", "PHOTO", "CAROUSEL"])
  assert.ok(dry.body.posts[1].brackets.includes("[DATE]"), "unresolved brackets flagged")
  assert.equal(dry.body.rules.length, 2)
  assert.equal(dry.body.sources.length, 1)
  assert.equal(dry.body.ideas.length, 2)
  assert.equal(await prisma.post.count({ where: { projectId: project.id } }), 0, "dry run wrote nothing")

  const done = await upload(manager, false)
  assert.equal(done.status, 201, JSON.stringify(done.body))
  assert.deepEqual(done.body.created, { posts: 3, rules: 2, sources: 1, ideas: 2 })
  const first = await prisma.post.findFirst({ where: { projectId: project.id, title: { contains: "pantry" } }, select: { status: true, hook: true, referenceUrl: true, contentOutline: true } })
  assert.equal(first.status, "DRAFT")
  assert.equal(first.hook, "Your pantry is lying to you")
  assert.match(first.referenceUrl ?? "", /example\.com\/ref/)
  const source = await prisma.contentSource.findFirst({ where: { projectId: project.id }, select: { status: true } })
  assert.equal(source.status, "RECHECK", "\"recheck\" in the source text marks it")
  assert.ok(await prisma.auditLog.count({ where: { action: "CONTENT_CALENDAR_IMPORT", entityId: project.id } }) >= 1, "import audited")

  const again = await upload(manager, false)
  assert.equal(again.status, 201)
  assert.deepEqual(again.body.created, { posts: 0, rules: 0, sources: 0, ideas: 0 }, "duplicates skipped")
  assert.equal(await prisma.post.count({ where: { projectId: project.id } }), 3)
})

// ── Planner ──────────────────────────────────────────────────────────────────────
test("calendar returns the month with a mix check", async () => {
  const res = await calendar()
  assert.equal(res.status, 200)
  assert.equal(res.body.posts.length, 3)
  assert.equal(res.body.mix.total, 3)
  assert.equal(res.body.mix.byType.CAROUSEL, 2)
  assert.equal(res.body.mix.byType.PHOTO, 1)
  assert.ok(res.body.mix.brackets.some((b) => b.items.includes("[DATE]")))
  assert.ok(res.body.posts.every((p) => !("password" in (p.assignedTo ?? {}))))
})

test("inline edits: date move, stale version, content edit", async () => {
  const post = (await calendar()).body.posts.find((p) => p.title.includes("Myths"))
  const url = `${P}/calendar/posts/${post.id}`
  const moved = await manager.req(url, { method: "PATCH", json: { date: "2031-03-12", expectedVersion: post.version } })
  assert.equal(moved.status, 200, JSON.stringify(moved.body))
  const fresh = await prisma.post.findUnique({ where: { id: post.id }, select: { version: true, scheduledAt: true } })
  assert.equal(fresh.scheduledAt.toISOString().slice(0, 10), "2031-03-12")

  assert.equal(fresh.version, post.version, "moving a date keeps the version, so rule ticks survive")

  const edited = await manager.req(url, { method: "PATCH", json: { hook: "Three myths, busted", expectedVersion: fresh.version } })
  assert.equal(edited.status, 200, JSON.stringify(edited.body))
  assert.equal((await prisma.post.findUnique({ where: { id: post.id }, select: { hook: true } })).hook, "Three myths, busted")

  const stale = await manager.req(url, { method: "PATCH", json: { hook: "x", expectedVersion: fresh.version + 1 } })
  assert.equal(stale.status, 409, "an edit made against another version is a conflict")

  // Changing what an approved post says sends it back for approval under a new version.
  await prisma.post.update({ where: { id: post.id }, data: { status: "APPROVED", designerHeadApproval: "APPROVED" } })
  const reopened = await manager.req(url, { method: "PATCH", json: { hook: "Three myths, re-checked", expectedVersion: fresh.version } })
  assert.equal(reopened.status, 200, JSON.stringify(reopened.body))
  const after = await prisma.post.findUnique({ where: { id: post.id }, select: { status: true, version: true } })
  assert.notEqual(after.status, "APPROVED")
  assert.equal(after.version, fresh.version + 1)
  await prisma.post.update({ where: { id: post.id }, data: { status: "DRAFT", designerHeadApproval: "DRAFT" } })

  // A scheduled post is rescheduled from its own page, not by dragging on the plan.
  await prisma.post.update({ where: { id: post.id }, data: { status: "SCHEDULED" } })
  const v = (await prisma.post.findUnique({ where: { id: post.id }, select: { version: true } })).version
  assert.equal((await manager.req(url, { method: "PATCH", json: { date: "2031-03-13", expectedVersion: v } })).status, 409)
  await prisma.post.update({ where: { id: post.id }, data: { status: "DRAFT" } })

  // A post from another project cannot be edited through this one.
  const other = await prisma.post.findFirst({ where: { projectId: { not: project.id } }, select: { id: true } })
  if (other) assert.equal((await manager.req(`${P}/calendar/posts/${other.id}`, { method: "PATCH", json: { hook: "x", expectedVersion: 1 } })).status, 404)
})

test("ideas become draft posts; sources link only this project's posts", async () => {
  const ideas = (await manager.req(`${P}/ideas`)).body.ideas
  const idea = ideas.find((i) => i.title.includes("Behind the counter"))
  const made = await manager.req(`${P}/calendar`, { method: "POST", json: { title: idea.title, type: "REEL", date: "2031-03-20", ideaId: idea.id } })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  assert.equal(await prisma.contentIdea.count({ where: { id: idea.id } }), 0, "scheduled idea leaves the parking lot")
  assert.equal((await manager.req(`${P}/calendar`, { method: "POST", json: { title: "x", type: "REEL", ideaId: idea.id } })).status, 404, "an idea is used once")

  const source = (await manager.req(`${P}/sources`)).body.sources[0]
  const mine = (await calendar()).body.posts[0]
  const other = await prisma.post.findFirst({ where: { projectId: { not: project.id } }, select: { id: true } })
  const linked = await manager.req(`${P}/sources/${source.id}`, { method: "PATCH", json: { postIds: [mine.id, ...(other ? [other.id] : [])], status: "VERIFIED" } })
  assert.equal(linked.status, 200, JSON.stringify(linked.body))
  const row = await prisma.contentSource.findUnique({ where: { id: source.id }, select: { status: true, posts: { select: { id: true } } } })
  assert.deepEqual(row.posts.map((p) => p.id), [mine.id], "foreign post ids are dropped")
  assert.equal(row.status, "VERIFIED")
})

// ── Rule gate ────────────────────────────────────────────────────────────────────
test("approval waits for every active rule, ticked on the current version", async () => {
  const post = (await calendar()).body.posts.find((p) => p.title.includes("pantry"))
  await prisma.post.update({ where: { id: post.id }, data: { status: "SUBMITTED", designerHeadApproval: "SUBMITTED", assignedToId: designerUser.id, assignedUsers: { connect: [{ id: designerUser.id }] } } })

  const blocked = await manager.req(`/api/posts/${post.id}/workflow`, { method: "POST", json: { action: "APPROVE" } })
  assert.equal(blocked.status, 409, JSON.stringify(blocked.body))
  assert.match(blocked.body.error, /rules/i)

  const list = await manager.req(`/api/posts/${post.id}/rule-checks`)
  assert.equal(list.status, 200)
  assert.equal(list.body.canTick, true)
  assert.equal(list.body.rules.length, 2)

  // The designer can see the checklist on their own post, but not tick it.
  const theirs = await designer.req(`/api/posts/${post.id}/rule-checks`)
  assert.equal(theirs.status, 200)
  assert.equal(theirs.body.canTick, false)
  assert.equal((await designer.req(`/api/posts/${post.id}/rule-checks`, { method: "PUT", json: { ruleId: list.body.rules[0].id, checked: true } })).status, 403)

  // A rule from another project is not this post's to tick.
  const foreign = await prisma.contentRule.findFirst({ where: { projectId: { not: project.id } }, select: { id: true } })
  if (foreign) assert.equal((await manager.req(`/api/posts/${post.id}/rule-checks`, { method: "PUT", json: { ruleId: foreign.id, checked: true } })).status, 404)

  for (const r of list.body.rules) {
    assert.equal((await manager.req(`/api/posts/${post.id}/rule-checks`, { method: "PUT", json: { ruleId: r.id, checked: true } })).status, 200)
  }
  // A paused rule no longer gates.
  const extra = await manager.req(`${P}/rules`, { method: "POST", json: { title: `${TAG} Paused rule` } })
  assert.equal(extra.status, 201)
  assert.equal((await manager.req(`/api/posts/${post.id}/workflow`, { method: "POST", json: { action: "APPROVE" } })).status, 409, "a new rule needs ticking too")
  assert.equal((await manager.req(`${P}/rules/${extra.body.rule?.id ?? extra.body.id}`, { method: "PATCH", json: { active: false } })).status, 200)

  const ok = await manager.req(`/api/posts/${post.id}/workflow`, { method: "POST", json: { action: "APPROVE" } })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))
})

test("rules are managed only with projects:update, and deletes are audited", async () => {
  assert.ok([403, 404].includes((await designer.req(`${P}/rules`, { method: "POST", json: { title: "x" } })).status))
  const rule = (await manager.req(`${P}/rules`)).body.rules.find((r) => r.title.includes("Paused"))
  assert.equal((await manager.req(`${P}/rules/${rule.id}`, { method: "DELETE" })).status, 200)
  assert.equal(await prisma.auditLog.count({ where: { action: "CONTENT_RULE_DELETE", createdAt: { gte: started } } }) >= 1, true)
})
