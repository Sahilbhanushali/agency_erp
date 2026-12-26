import { NextResponse, type NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"
import { invalid, requireProjectAccess, serverError } from "@/lib/content-calendar/access"
import { ideaCreateSchema } from "@/lib/content-calendar/schema"

export const dynamic = "force-dynamic"
const IDEA_SELECT = { id: true, title: true, hook: true, outline: true, format: true, createdAt: true, createdBy: { select: { id: true, name: true } } } as const

/** GET — parked ideas: not on a date yet. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const gate = await requireProjectAccess(id, "posts", "read")
  if (!gate.ok) return gate.response
  try {
    const ideas = await prisma.contentIdea.findMany({ where: { projectId: id }, orderBy: { createdAt: "asc" }, take: 300, select: IDEA_SELECT })
    return NextResponse.json({ ideas })
  } catch (error) {
    return serverError("ideas list", error, "Could not load the ideas")
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const gate = await requireProjectAccess(id, "posts", "create")
  if (!gate.ok) return gate.response
  const parsed = ideaCreateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    const idea = await prisma.contentIdea.create({ data: { ...parsed.data, projectId: id, createdById: gate.userId }, select: IDEA_SELECT })
    return NextResponse.json(idea, { status: 201 })
  } catch (error) {
    return serverError("idea create", error, "Could not add the idea")
  }
}
