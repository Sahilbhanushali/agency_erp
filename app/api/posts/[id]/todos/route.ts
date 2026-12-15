import { type NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { can, requireSession } from "@/lib/api-auth"
import { assertPostAccess, workflowErrorResponse } from "@/lib/posts/workflow"

export const dynamic = "force-dynamic"

/**
 * GET /api/posts/:id/todos — to-dos linked to this post (directly, or through a task on
 * it). Daily-plan to-dos: your own, or everyone's with todos:read (the "see team's day"
 * permission). Personal to-dos are private and only ever their owner's.
 */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id: postId } = await context.params
  try {
    await assertPostAccess(auth.session, auth.userId, postId, "read")
  } catch (error) {
    return workflowErrorResponse(error)
  }
  try {
    const team = await can(auth.session, "todos", "read")
    const [daily, personal] = await Promise.all([
      prisma.dailyTodo.findMany({
        where: { OR: [{ postId }, { task: { postId } }], ...(team ? {} : { userId: auth.userId }) },
        orderBy: [{ date: "desc" }, { position: "asc" }],
        take: 100,
        select: {
          id: true, userId: true, postId: true, title: true, notes: true, status: true, priority: true, progress: true, date: true, completedAt: true, blocker: true, createdAt: true, updatedAt: true,
          user: { select: { id: true, name: true, avatar: true } },
          task: { select: { id: true, title: true } },
        },
      }),
      prisma.personalTodo.findMany({
        where: { postId, userId: auth.userId },
        orderBy: [{ completedAt: "asc" }, { dueAt: "asc" }],
        take: 50,
        select: { id: true, title: true, notes: true, priority: true, dueAt: true, completedAt: true, createdAt: true, postId: true },
      }),
    ])
    return NextResponse.json({ daily, personal, seesTeam: team })
  } catch (error) {
    console.error("[posts/todos] failed:", error)
    return NextResponse.json({ error: "Could not load to-dos" }, { status: 500 })
  }
}
