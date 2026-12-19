import { NextResponse, type NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"
import { invalid, requireProjectAccess, serverError } from "@/lib/content-calendar/access"
import { sourceUpdateSchema } from "@/lib/content-calendar/schema"

export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string; sourceId: string }> }
const SOURCE_SELECT = {
  id: true, category: true, item: true, source: true, status: true, usedIn: true, updatedAt: true,
  posts: { select: { id: true, title: true, scheduledAt: true }, orderBy: { scheduledAt: "asc" as const } },
} as const

/** PATCH — edit, verify, or relink to posts (postIds replaces the links). */
export async function PATCH(request: NextRequest, context: Ctx) {
  const { id, sourceId } = await context.params
  const gate = await requireProjectAccess(id, "posts", "create")
  if (!gate.ok) return gate.response
  const parsed = sourceUpdateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  const { postIds, ...data } = parsed.data
  try {
    if (!(await prisma.contentSource.count({ where: { id: sourceId, projectId: id } }))) {
      return NextResponse.json({ error: "Source not found" }, { status: 404 })
    }
    const posts = postIds ? await prisma.post.findMany({ where: { id: { in: postIds }, projectId: id }, select: { id: true } }) : null
    const source = await prisma.contentSource.update({
      where: { id: sourceId },
      data: { ...data, ...(posts ? { posts: { set: posts } } : {}) },
      select: SOURCE_SELECT,
    })
    return NextResponse.json(source)
  } catch (error) {
    return serverError("source update", error, "Could not save the source")
  }
}

/** DELETE — audited, like every delete. */
export async function DELETE(_request: NextRequest, context: Ctx) {
  const { id, sourceId } = await context.params
  const gate = await requireProjectAccess(id, "posts", "create")
  if (!gate.ok) return gate.response
  try {
    const before = await prisma.contentSource.findFirst({ where: { id: sourceId, projectId: id }, select: { category: true, item: true, source: true, status: true } })
    if (!before) return NextResponse.json({ error: "Source not found" }, { status: 404 })
    await prisma.contentSource.delete({ where: { id: sourceId } })
    await prisma.auditLog.create({ data: { userId: gate.userId, action: "CONTENT_SOURCE_DELETE", entityType: "ContentSource", entityId: sourceId, oldValues: JSON.stringify({ projectId: id, ...before }) } })
    return NextResponse.json({ ok: true })
  } catch (error) {
    return serverError("source delete", error, "Could not delete the source")
  }
}
