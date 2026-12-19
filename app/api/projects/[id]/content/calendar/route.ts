import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { invalid, requireProjectAccess, serverError } from "@/lib/content-calendar/access"
import { dateToScheduled, planPostCreateSchema } from "@/lib/content-calendar/schema"
import { calendarPosts, mixCheck, PLAN_POST_SELECT } from "@/lib/content-calendar/service"

export const dynamic = "force-dynamic"

const rangeSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine((r) => r.from <= r.to, "from must be on or before to")
  .refine((r) => (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 <= 186, "Ask for at most six months at a time")

/**
 * GET /api/projects/[id]/content/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD
 * The planned posts in that range, the ones without a date yet, and the mix check.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const gate = await requireProjectAccess(id, "posts", "read")
  if (!gate.ok) return gate.response
  const range = rangeSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!range.success) return invalid(range.error)
  try {
    const [project, { dated, unscheduled }] = await Promise.all([
      prisma.project.findUnique({
        where: { id },
        select: { id: true, name: true, type: true, client: { select: { id: true, name: true, company: true } } },
      }),
      calendarPosts(id, range.data.from, range.data.to),
    ])
    return NextResponse.json(
      { project, posts: dated, unscheduled, mix: mixCheck([...dated, ...unscheduled]) },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (error) {
    return serverError("calendar list", error, "Could not load the content calendar")
  }
}

/** POST — plan a post on a day (a DRAFT on Instagram), optionally from a parked idea. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const gate = await requireProjectAccess(id, "posts", "create")
  if (!gate.ok) return gate.response
  const parsed = planPostCreateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  const { ideaId, date, ...plan } = parsed.data
  try {
    const post = await prisma.$transaction(async (tx) => {
      if (ideaId) {
        // The idea becomes this post: it must be this project's, and it leaves the list.
        const { count } = await tx.contentIdea.deleteMany({ where: { id: ideaId, projectId: id } })
        if (count === 0) throw Object.assign(new Error("idea"), { status: 404 })
      }
      return tx.post.create({
        data: {
          ...plan,
          projectId: id,
          scheduledAt: date ? dateToScheduled(date) : null,
          createdById: gate.userId,
          platforms: { create: [{ platform: "INSTAGRAM" }] },
        },
        select: PLAN_POST_SELECT,
      })
    })
    return NextResponse.json(post, { status: 201 })
  } catch (error) {
    if ((error as { status?: number }).status === 404) {
      return NextResponse.json({ error: "That idea is no longer in the list" }, { status: 404 })
    }
    return serverError("calendar create", error, "Could not add the post")
  }
}
