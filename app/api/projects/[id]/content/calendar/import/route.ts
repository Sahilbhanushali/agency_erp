import { NextResponse, type NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"
import { can } from "@/lib/api-auth"
import { requireProjectAccess, serverError } from "@/lib/content-calendar/access"
import { IMPORT_MAX_BYTES, parseCalendarWorkbook } from "@/lib/content-calendar/import"
import { dateToScheduled, scheduledToDate } from "@/lib/content-calendar/schema"
import { SheetLinkError, fetchSheetWorkbook } from "@/lib/content-calendar/sheet-link"

export const dynamic = "force-dynamic"

/**
 * POST /api/projects/[id]/content/calendar/import   (multipart: file=<.xlsx>, or url=<Google Sheets/Drive link>)
 *   ?dryRun=1 → what the file holds and what would be created; nothing is written
 *   otherwise → creates it: draft posts on their dates, rules, sources and ideas
 *
 * Re-importing the same file is safe: a post with the same title on the same day, a rule
 * with the same name, a source with the same text and an idea with the same title are
 * skipped, not duplicated.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await context.params
  const gate = await requireProjectAccess(projectId, "posts", "create")
  if (!gate.ok) return gate.response
  const dryRun = request.nextUrl.searchParams.get("dryRun") === "1"

  if (Number(request.headers.get("content-length") ?? 0) > IMPORT_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "That file is over 5 MB" }, { status: 413 })
  }
  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  const link = form?.get("url")
  let buffer: ArrayBuffer
  if (typeof link === "string" && link.trim()) {
    if (link.length > 500) return NextResponse.json({ error: "That link is too long" }, { status: 422 })
    try {
      buffer = await fetchSheetWorkbook(link, IMPORT_MAX_BYTES)
    } catch (error) {
      if (error instanceof SheetLinkError) return NextResponse.json({ error: error.message }, { status: error.status })
      return serverError("sheet link", error, "Could not fetch that sheet. Try again, or upload it as .xlsx.")
    }
  } else {
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Paste a sheet link or choose a spreadsheet to import" }, { status: 422 })
    if (file.size > IMPORT_MAX_BYTES) return NextResponse.json({ error: "That file is over 5 MB" }, { status: 413 })
    buffer = await file.arrayBuffer()
  }
  const head = new Uint8Array(buffer.slice(0, 4))
  // .xlsx is a zip archive; anything else (CSV, old .xls, a renamed file) is refused clearly.
  if (!(head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04)) {
    return NextResponse.json(
      { error: "That isn't an Excel workbook. In Google Sheets use File → Download → Microsoft Excel (.xlsx)." },
      { status: 415 },
    )
  }

  let parsed
  try {
    parsed = await parseCalendarWorkbook(buffer)
  } catch (error) {
    console.warn("[content-calendar] unreadable workbook:", error)
    return NextResponse.json({ error: "Could not read that workbook. Download it again as .xlsx and retry." }, { status: 422 })
  }

  try {
    const mayEditRules = await can(gate.session, "projects", "update")
    const [posts, rules, sources, ideas] = await Promise.all([
      prisma.post.findMany({ where: { projectId }, select: { title: true, scheduledAt: true } }),
      prisma.contentRule.findMany({ where: { projectId }, select: { title: true } }),
      prisma.contentSource.findMany({ where: { projectId }, select: { item: true } }),
      prisma.contentIdea.findMany({ where: { projectId }, select: { title: true } }),
    ])
    const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ")
    const havePosts = new Set(posts.map((p) => `${key(p.title)}|${scheduledToDate(p.scheduledAt) ?? ""}`))
    const haveRules = new Set(rules.map((r) => key(r.title)))
    const haveSources = new Set(sources.map((s) => key(s.item)))
    const haveIdeas = new Set(ideas.map((i) => key(i.title)))

    const preview = {
      ...parsed,
      posts: parsed.posts.map((p) => ({ ...p, duplicate: havePosts.has(`${key(p.title)}|${p.date ?? ""}`) })),
      rules: parsed.rules.map((r) => ({ ...r, duplicate: haveRules.has(key(r.title)) })),
      sources: parsed.sources.map((s) => ({ ...s, duplicate: haveSources.has(key(s.item)) })),
      ideas: parsed.ideas.map((i) => ({ ...i, duplicate: haveIdeas.has(key(i.title)) })),
      warnings: [
        ...parsed.warnings,
        ...(parsed.rules.length && !mayEditRules ? ["Rules are skipped: changing a project's rules needs project edit permission."] : []),
      ],
    }
    if (dryRun) return NextResponse.json(preview)

    // Also de-duplicate within the file itself.
    const seen = new Set<string>()
    const fresh = <T,>(list: (T & { duplicate: boolean })[], k: (x: T) => string) =>
      list.filter((x) => {
        const id = k(x)
        if (x.duplicate || seen.has(id)) return false
        seen.add(id)
        return true
      })
    const newPosts = fresh(preview.posts, (p) => `p|${key(p.title)}|${p.date ?? ""}`)
    const newRules = mayEditRules ? fresh(preview.rules, (r) => `r|${key(r.title)}`) : []
    const newSources = fresh(preview.sources, (s) => `s|${key(s.item)}`)
    const newIdeas = fresh(preview.ideas, (i) => `i|${key(i.title)}`)
    const startAt = (await prisma.contentRule.count({ where: { projectId } })) * 10

    await prisma.$transaction(
      async (tx) => {
        for (const p of newPosts) {
          await tx.post.create({
            data: {
              projectId,
              title: p.title,
              type: p.type,
              scheduledAt: p.date ? dateToScheduled(p.date) : null,
              hook: p.hook,
              visualDirection: p.visualDirection,
              contentOutline: p.contentOutline,
              referenceUrl: p.referenceUrl,
              createdById: gate.userId,
              platforms: { create: [{ platform: "INSTAGRAM" }] },
            },
            select: { id: true },
          })
        }
        if (newRules.length) {
          await tx.contentRule.createMany({
            data: newRules.map((r, i) => ({ projectId, title: r.title, detail: r.detail, position: startAt + (i + 1) * 10 })),
          })
        }
        if (newSources.length) {
          await tx.contentSource.createMany({
            data: newSources.map((s) => ({
              projectId,
              category: s.category.slice(0, 80),
              item: s.item,
              source: s.source,
              usedIn: s.usedIn,
              // The sheet's own wording decides: "recheck"/"confirm"/"verify" means not yet.
              status: s.source && /recheck|confirm|verify/i.test(s.source) ? "RECHECK" : "UNVERIFIED",
            })),
          })
        }
        if (newIdeas.length) {
          await tx.contentIdea.createMany({
            data: newIdeas.map((i) => ({ projectId, title: i.title, hook: i.hook, outline: i.outline, format: i.format, createdById: gate.userId })),
          })
        }
        await tx.auditLog.create({
          data: {
            userId: gate.userId,
            action: "CONTENT_CALENDAR_IMPORT",
            entityType: "Project",
            entityId: projectId,
            newValues: JSON.stringify({ from: typeof link === "string" && link.trim() ? link.trim().slice(0, 200) : file instanceof File ? file.name.slice(0, 120) : null, posts: newPosts.length, rules: newRules.length, sources: newSources.length, ideas: newIdeas.length }),
          },
        })
      },
      { timeout: 60_000 },
    )

    return NextResponse.json(
      {
        created: { posts: newPosts.length, rules: newRules.length, sources: newSources.length, ideas: newIdeas.length },
        skipped: {
          posts: preview.posts.length - newPosts.length,
          rules: preview.rules.length - newRules.length,
          sources: preview.sources.length - newSources.length,
          ideas: preview.ideas.length - newIdeas.length,
        },
      },
      { status: 201 },
    )
  } catch (error) {
    return serverError("import", error, "Could not import the calendar")
  }
}
