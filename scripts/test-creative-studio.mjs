/**
 * Creative Studio: designs (fixed page size), shapes, typography validation, and public
 * view-only links (create → open → images → revoke → expired) — end to end against a
 * RUNNING app and the dev seed.
 *
 *   npm run dev
 *   npm run test:studio:api            (BASE_URL defaults to http://localhost:3000)
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { PrismaClient } from "@prisma/client"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const prisma = new PrismaClient()
const TAG = `[E2E-STUDIO] ${Date.now()}`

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
      const devCompileHiccup = res.status >= 404 && typeof body === "string" && text.startsWith("<!DOCTYPE") && !path.startsWith("/share/")
      if (devCompileHiccup && attempt < 3) { await new Promise((r) => setTimeout(r, 1500)); continue }
      return { status: res.status, body, text }
    }
  }
}

const admin = await session("admin@gmail.com", "admin@123")
const designer = await session("designer@seed.test")
const anon = await session(null)
const boards = []

after(async () => {
  await prisma.canvas.deleteMany({ where: { id: { in: boards } } })
  await prisma.$disconnect()
})

test("design: needs a size, keeps it, and duplicates with it", async () => {
  const bad = await admin("/api/canvases", { method: "POST", json: { title: `${TAG} no size`, kind: "DESIGN" } })
  assert.equal(bad.status, 422, "a design without a page size is refused")
  const mk = await admin("/api/canvases", { method: "POST", json: { title: `${TAG} post`, kind: "DESIGN", width: 1080, height: 1350 } })
  assert.equal(mk.status, 201, JSON.stringify(mk.body))
  boards.push(mk.body.id)
  const got = await admin(`/api/canvases/${mk.body.id}`)
  assert.equal(got.body.canvas.kind, "DESIGN")
  assert.deepEqual([got.body.canvas.width, got.body.canvas.height], [1080, 1350])
  assert.equal(got.body.canvas.background, "#ffffff", "designs start on a white page")
  const dup = await admin(`/api/canvases/${mk.body.id}/duplicate`, { method: "POST" })
  boards.push(dup.body.id)
  const copy = await prisma.canvas.findUnique({ where: { id: dup.body.id }, select: { width: true, height: true, kind: true } })
  assert.deepEqual(copy, { width: 1080, height: 1350, kind: "DESIGN" })
})

test("elements: shapes, typography and style fields validate; bad fonts are refused", async () => {
  const board = boards[0]
  const shape = await admin(`/api/canvases/${board}/elements`, { method: "POST", json: { type: "SHAPE", x: 0, y: 0, width: 200, height: 200, data: { shape: "star", points: 6, fill: "#f97316", rotation: 15, opacity: 0.8 } } })
  assert.equal(shape.status, 201, JSON.stringify(shape.body))
  assert.equal(shape.body.data.shape, "star")
  assert.equal(shape.body.data.locked, false, "style defaults are filled in")

  const text = await admin(`/api/canvases/${board}/elements`, { method: "POST", json: { type: "HEADING", x: 0, y: 0, width: 600, height: 120, data: { text: "शुभ दीपावली", fontFamily: "hind", fontWeight: 700, letterSpacing: 2, align: "center", textTransform: "uppercase" } } })
  assert.equal(text.status, 201, JSON.stringify(text.body))
  assert.equal(text.body.data.fontFamily, "hind")

  const badFont = await admin(`/api/canvases/${board}/elements/${text.body.id}`, { method: "PATCH", json: { data: { fontFamily: "comic-sans" } } })
  assert.equal(badFont.status, 422, "only fonts the app ships can be stored")
  const badWeight = await admin(`/api/canvases/${board}/elements/${text.body.id}`, { method: "PATCH", json: { data: { fontWeight: 450 } } })
  assert.equal(badWeight.status, 422)
  const ok = await admin(`/api/canvases/${board}/elements/${text.body.id}`, { method: "PATCH", json: { data: { italic: true, hidden: true, name: "Greeting" } } })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))

  // Older boards keep working: an element saved before the new fields still loads and edits.
  const legacy = await prisma.canvasElement.create({ data: { canvasId: board, type: "TEXT", x: 0, y: 0, width: 100, height: 50, z: 0, data: { text: "old", fontSize: 16, color: "#0f172a", align: "left", bold: true } } })
  const edit = await admin(`/api/canvases/${board}/elements/${legacy.id}`, { method: "PATCH", json: { data: { text: "still editable" } } })
  assert.equal(edit.status, 200, JSON.stringify(edit.body))
})

test("public link: created by sharers only, opens without login, hides hidden items, revocable", async () => {
  const board = boards[0]
  assert.equal((await anon(`/api/canvases/${board}/share-links`, { method: "POST", json: {} })).status, 401)
  const denied = await designer(`/api/canvases/${board}/share-links`, { method: "POST", json: {} })
  assert.ok([403, 404].includes(denied.status), `a user without share rights on this board is refused (got ${denied.status})`)
  assert.equal((await admin(`/api/canvases/${board}/share-links`, { method: "POST", json: { expiresInDays: 12 } })).status, 422, "only the offered expiry choices")

  const mk = await admin(`/api/canvases/${board}/share-links`, { method: "POST", json: { expiresInDays: 7 } })
  assert.equal(mk.status, 201, JSON.stringify(mk.body))
  const token = mk.body.url.split("/").pop()
  assert.match(token, /^[A-Za-z0-9_-]{43}$/)
  const row = await prisma.canvasShareLink.findUnique({ where: { id: mk.body.link.id } })
  assert.notEqual(row.tokenHash, token, "only the hash is stored")
  assert.equal(mk.body.link.tokenHash, undefined, "the hash never leaves the server")

  const list = await admin(`/api/canvases/${board}/share-links`)
  assert.equal(list.body.links.length, 1)
  assert.ok(!JSON.stringify(list.body).includes(token), "the list never repeats the token")

  const page = await anon(`/share/board/${token}`)
  assert.equal(page.status, 200)
  assert.ok(page.text.includes(`${TAG} post`), "the board opens without a login")
  assert.ok(!page.text.includes("Greeting") && !page.text.includes("शुभ दीपावली"), "hidden items are not sent to the public page")
  assert.ok(!page.text.includes("admin@gmail.com"), "no people details")
  assert.equal((await prisma.canvasShareLink.findUnique({ where: { id: mk.body.link.id } })).viewCount, 1)

  assert.equal((await anon(`/api/share/board/${token}/images?key=2026/01/00000000-0000-0000-0000-000000000000.png`)).status, 404, "only images the board uses")
  assert.equal((await anon(`/share/board/${"x".repeat(43)}`)).text.includes("no longer works"), true, "an unknown token shows the dead-link page")

  const rv = await admin(`/api/canvases/${board}/share-links/${mk.body.link.id}`, { method: "DELETE" })
  assert.equal(rv.status, 200)
  assert.ok((await anon(`/share/board/${token}`)).text.includes("no longer works"), "a revoked link stops working at once")
  assert.equal((await admin(`/api/canvases/${board}/share-links/${mk.body.link.id}`, { method: "DELETE" })).status, 404)

  const exp = await admin(`/api/canvases/${board}/share-links`, { method: "POST", json: { expiresInDays: 1 } })
  await prisma.canvasShareLink.update({ where: { id: exp.body.link.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
  assert.ok((await anon(`/share/board/${exp.body.url.split("/").pop()}`)).text.includes("no longer works"), "an expired link stops working")

  const audit = await prisma.auditLog.count({ where: { entityType: "CANVAS_SHARE_LINK", entityId: { in: [mk.body.link.id, exp.body.link.id] } } })
  assert.equal(audit, 3, "create, revoke and create are audited")
})

test("fonts: Google catalogue is searchable, cached, signed-in only; Google fonts can be stored", async () => {
  assert.equal((await anon("/api/fonts")).status, 401)
  const first = await admin("/api/fonts?limit=5")
  assert.equal(first.status, 200, JSON.stringify(first.body))
  assert.ok(first.body.total > 1000, `the whole Google library is offered (got ${first.body.total})`)
  const deva = await admin("/api/fonts?script=devanagari&limit=100")
  assert.ok(deva.body.fonts.every((f) => f.scripts.includes("devanagari")), "script filter")
  const one = await admin("/api/fonts?family=Poppins")
  assert.deepEqual(one.body.font.weights, [100, 200, 300, 400, 500, 600, 700, 800, 900])
  const t0 = Date.now()
  await admin("/api/fonts?q=roboto")
  assert.ok(Date.now() - t0 < 1500, "later searches come from the cache, not Google")

  const board = boards[0]
  const el = await admin(`/api/canvases/${board}/elements`, { method: "POST", json: { type: "TEXT", x: 0, y: 0, width: 200, height: 60, data: { text: "Hi", fontFamily: "gf:Playfair Display SC", fontWeight: 700 } } })
  assert.equal(el.status, 201, JSON.stringify(el.body))
  assert.equal(el.body.data.fontFamily, "gf:Playfair Display SC")
  const bad = await admin(`/api/canvases/${board}/elements/${el.body.id}`, { method: "PATCH", json: { data: { fontFamily: "gf:<script>" } } })
  assert.equal(bad.status, 422, "font names are validated")
})
