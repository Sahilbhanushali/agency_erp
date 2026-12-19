import { NextResponse, type NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"
import { invalid, requireProjectAccess, serverError } from "@/lib/content-calendar/access"
import { sourceCreateSchema } from "@/lib/content-calendar/schema"

export const dynamic = "force-dynamic"

const SOURCE_SELECT = {
  id: true, category: true, item: true, source: true, status: true, usedIn: true, updatedAt: true,
  posts: { select: { id: true, title: true, scheduledAt: true }, orderBy: { scheduledAt: "asc" as const } },
} as const

/** GET — "Trends & sources": facts the calendar relies on, where they came from, and whether they are verified. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const gate = await requireProjectAccess(id, "posts", "read")
  if (!gate.ok) return gate.response
  try {
    const sources = await prisma.contentSource.findMany({ where: { projectId: id }, orderBy: [{ category: "asc" }, { createdAt: "asc" }], take: 300, select: SOURCE_SELECT })
    return NextResponse.json({ sources })
  } catch (error) {
    return serverError("sources list", error, "Could not load the sources")
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const gate = await requireProjectAccess(id, "posts", "create")
  if (!gate.ok) return gate.response
  const parsed = sourceCreateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  const { postIds, ...data } = parsed.data
  try {
    // Only this project's posts can be linked; anything else is silently not a match.
    const posts = postIds?.length ? await prisma.post.findMany({ where: { id: { in: postIds }, projectId: id }, select: { id: true } }) : []
    const source = await prisma.contentSource.create({
      data: { ...data, projectId: id, posts: { connect: posts } },
      select: SOURCE_SELECT,
    })
    return NextResponse.json(source, { status: 201 })
  } catch (error) {
    return serverError("source create", error, "Could not add the source")
  }
}
