import { NextResponse, type NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"
import { invalid, requireProjectAccess, serverError } from "@/lib/content-calendar/access"
import { ideaUpdateSchema } from "@/lib/content-calendar/schema"

export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string; ideaId: string }> }
const IDEA_SELECT = { id: true, title: true, hook: true, outline: true, format: true, createdAt: true, createdBy: { select: { id: true, name: true } } } as const

export async function PATCH(request: NextRequest, context: Ctx) {
  const { id, ideaId } = await context.params
  const gate = await requireProjectAccess(id, "posts", "create")
  if (!gate.ok) return gate.response
  const parsed = ideaUpdateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    if (!(await prisma.contentIdea.count({ where: { id: ideaId, projectId: id } }))) {
      return NextResponse.json({ error: "Idea not found" }, { status: 404 })
    }
    const idea = await prisma.contentIdea.update({ where: { id: ideaId }, data: parsed.data, select: IDEA_SELECT })
    return NextResponse.json(idea)
  } catch (error) {
    return serverError("idea update", error, "Could not save the idea")
  }
}

/** DELETE — drop an idea (scheduling one goes through POST …/calendar with ideaId instead). Audited. */
export async function DELETE(_request: NextRequest, context: Ctx) {
  const { id, ideaId } = await context.params
  const gate = await requireProjectAccess(id, "posts", "create")
  if (!gate.ok) return gate.response
  try {
    const before = await prisma.contentIdea.findFirst({ where: { id: ideaId, projectId: id }, select: { title: true } })
    if (!before) return NextResponse.json({ error: "Idea not found" }, { status: 404 })
    await prisma.contentIdea.delete({ where: { id: ideaId } })
    await prisma.auditLog.create({ data: { userId: gate.userId, action: "CONTENT_IDEA_DELETE", entityType: "ContentIdea", entityId: ideaId, oldValues: JSON.stringify({ projectId: id, ...before }) } })
    return NextResponse.json({ ok: true })
  } catch (error) {
    return serverError("idea delete", error, "Could not delete the idea")
  }
}
