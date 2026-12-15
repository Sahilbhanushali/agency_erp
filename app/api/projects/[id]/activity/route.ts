import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"

export const dynamic = "force-dynamic"

const query = z.object({
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(5).max(50).default(25),
})

const POST_TEXT: Record<string, string> = {
  SUBMIT: "submitted for approval", APPROVE: "approved", REJECT: "rejected", REQUEST_CHANGES: "requested changes on",
  CLIENT_APPROVE: "client approved", CLIENT_REQUEST_CHANGES: "client requested changes on", SCHEDULE: "scheduled",
  RESCHEDULE: "rescheduled", UNSCHEDULE: "unscheduled", PUBLISH: "published", CANCEL: "cancelled", REOPEN: "reopened",
  EDIT_INVALIDATE: "edited after approval (approval reset)", CLIENT_TOGGLE: "changed client approval for",
  PLANNED_DATE: "changed the planned publish date of", CREATED: "created",
}
const TASK_TEXT: Record<string, string> = {
  CREATED: "created task", ASSIGNED: "assigned", UNASSIGNED: "unassigned", DUE_DATE_CHANGED: "changed the due date of",
  STATUS_CHANGED: "moved", COMPLETED: "completed", REOPENED: "reopened",
}
const ACTIVITY_TEXT: Record<string, string> = {
  PROJECT_CREATED: "created the project", PROJECT_UPDATED: "updated the project", POST_CREATED: "created post",
  POST_ASSIGNED: "assigned", DESIGN_UPLOADED: "uploaded a design for", ASSET_UPLOADED: "uploaded a file to", COMMENT_ADDED: "commented on",
}

/**
 * The project's history, newest first: workflow decisions on its posts, task progress,
 * and project-level activity. Paged by time (`before` = the last item's timestamp), so
 * a long-running project never loads its whole history at once.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireCan("projects", "read")
  if (!auth.ok) return auth.response
  const { id } = await context.params
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: "Invalid query" }, { status: 422 })
  const { before, limit } = parsed.data
  const at = before ? { lt: new Date(before) } : undefined
  try {
    const [posts, tasks, acts] = await Promise.all([
      prisma.postStatusChange.findMany({
        where: { post: { projectId: id }, ...(at ? { createdAt: at } : {}) },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: { id: true, action: true, createdAt: true, reason: true, actorName: true, actor: { select: { name: true } }, post: { select: { id: true, title: true } } },
      }),
      prisma.taskEvent.findMany({
        where: { task: { OR: [{ projectId: id }, { post: { projectId: id } }] }, type: { not: "STATUS_CHANGED" }, ...(at ? { createdAt: at } : {}) },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: {
          id: true, type: true, createdAt: true, fromValue: true, toValue: true,
          actor: { select: { name: true } }, user: { select: { name: true } }, task: { select: { id: true, title: true } },
        },
      }),
      prisma.userActivity.findMany({
        where: { projectId: id, activityType: { in: Object.keys(ACTIVITY_TEXT) as never }, ...(at ? { createdAt: at } : {}) },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: { id: true, activityType: true, createdAt: true, description: true, entityType: true, entityId: true, user: { select: { name: true } } },
      }),
    ])
    const items = [
      ...posts.map((e) => ({
        id: `p-${e.id}`, kind: "post", action: e.action, at: e.createdAt, actor: e.actor?.name ?? e.actorName ?? "Someone",
        text: POST_TEXT[e.action] ?? e.action.toLowerCase(), subject: e.post.title, href: `/dashboard/projects/posts/${e.post.id}`, detail: e.reason,
      })),
      ...tasks.map((e) => ({
        id: `t-${e.id}`, kind: "task", action: e.type, at: e.createdAt, actor: e.actor?.name ?? "Someone",
        text: e.type === "ASSIGNED" || e.type === "UNASSIGNED" ? `${TASK_TEXT[e.type]} ${e.user?.name ?? "someone"} ${e.type === "ASSIGNED" ? "to" : "from"}` : TASK_TEXT[e.type],
        subject: e.task.title, href: `/dashboard/tasks?scope=all&task=${e.task.id}`,
        detail: e.type === "DUE_DATE_CHANGED" ? `${e.fromValue ? new Date(e.fromValue).toDateString() : "none"} → ${e.toValue ? new Date(e.toValue).toDateString() : "none"}` : null,
      })),
      ...acts.map((e) => ({
        id: `a-${e.id}`, kind: "project", action: e.activityType, at: e.createdAt, actor: e.user?.name ?? "Someone",
        // Older activity rows store a complete sentence ('Post "X" assigned to Y'); show it as written.
        text: e.description ? "·" : ACTIVITY_TEXT[e.activityType] ?? e.activityType.toLowerCase(), subject: e.description ?? "",
        href: e.entityType === "Post" && e.entityId ? `/dashboard/projects/posts/${e.entityId}` : null, detail: null,
      })),
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, limit)
    // Each source returned at most `limit` items, so the merged page is exact up to the
    // last item; the next page starts strictly before it.
    const nextBefore = items.length === limit ? items[items.length - 1].at.toISOString() : null
    return NextResponse.json({ items, nextBefore })
  } catch (error) {
    console.error("[projects/activity] failed:", error)
    return NextResponse.json({ error: "Could not load activity" }, { status: 500 })
  }
}
