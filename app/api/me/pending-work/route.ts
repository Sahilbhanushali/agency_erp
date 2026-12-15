import { NextResponse } from "next/server"
import { dayBounds } from "@/lib/tasks/due"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { can, contentScope, isClientContact, requireSession } from "@/lib/api-auth"
import { postsAttachedTo } from "@/lib/posts/workflow"

export const dynamic = "force-dynamic"

/**
 * GET /api/me/pending-work — what is waiting on the signed-in person, for the reminder
 * popup: posts awaiting their approval, their overdue and due-today tasks, and tasks
 * assigned or handed over to them by someone else in the last 7 days.
 */
export async function GET() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  if (await isClientContact(auth.session)) return NextResponse.json({ items: [], total: 0 })
  const me = auth.userId
  const now = new Date()
  const { startOfToday: start, startOfTomorrow: end } = dayBounds(now)
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000)
  const open: Prisma.TaskWhereInput = { status: { notIn: ["DONE", "CANCELLED"] }, assignees: { some: { id: me } } }
  try {
    const [canApprove, canTasks, scope] = await Promise.all([can(auth.session, "posts", "approve"), can(auth.session, "tasks", "read"), contentScope(auth.session)])
    const [approvals, approvalCount, overdue, overdueCount, dueToday, handedOver] = await Promise.all([
      canApprove
        ? prisma.post.findMany({
            where: { status: { in: ["SUBMITTED", "RESUBMITTED"] }, ...(scope === "all" ? {} : postsAttachedTo(me)) },
            orderBy: { updatedAt: "asc" }, take: 5,
            select: { id: true, title: true, updatedAt: true, project: { select: { name: true } } },
          })
        : [],
      canApprove ? prisma.post.count({ where: { status: { in: ["SUBMITTED", "RESUBMITTED"] }, ...(scope === "all" ? {} : postsAttachedTo(me)) } }) : 0,
      canTasks ? prisma.task.findMany({ where: { ...open, dueDate: { lt: start } }, orderBy: { dueDate: "asc" }, take: 5, select: { id: true, title: true, dueDate: true, priority: true } }) : [],
      canTasks ? prisma.task.count({ where: { ...open, dueDate: { lt: start } } }) : 0,
      canTasks ? prisma.task.findMany({ where: { ...open, dueDate: { gte: start, lt: end } }, orderBy: { dueDate: "asc" }, take: 5, select: { id: true, title: true, dueDate: true, priority: true } }) : [],
      canTasks
        ? prisma.taskEvent.findMany({
            where: { type: "ASSIGNED", userId: me, createdAt: { gte: weekAgo }, NOT: { actorId: me }, task: { status: { notIn: ["DONE", "CANCELLED"] }, assignees: { some: { id: me } } } },
            orderBy: { createdAt: "desc" }, take: 5,
            select: { id: true, createdAt: true, actor: { select: { name: true } }, task: { select: { id: true, title: true, dueDate: true, events: { where: { type: "UNASSIGNED", createdAt: { gte: weekAgo } }, select: { user: { select: { name: true } } }, take: 1 } } } },
          })
        : [],
    ])
    const items = [
      ...approvals.map((p) => ({ key: `ap:${p.id}`, kind: "approval" as const, title: p.title, sub: p.project.name, at: p.updatedAt, href: `/dashboard/projects/posts/${p.id}` })),
      ...overdue.map((t) => ({ key: `od:${t.id}`, kind: "overdue" as const, title: t.title, sub: t.priority, at: t.dueDate, href: `/dashboard/tasks?task=${t.id}` })),
      ...dueToday.map((t) => ({ key: `dt:${t.id}`, kind: "due_today" as const, title: t.title, sub: t.priority, at: t.dueDate, href: `/dashboard/tasks?task=${t.id}` })),
      ...handedOver.map((e) => ({
        key: `as:${e.id}`, kind: (e.task.events.length ? "forwarded" : "assigned") as "forwarded" | "assigned",
        title: e.task.title,
        sub: e.task.events.length ? `Handed over from ${e.task.events[0].user?.name ?? "someone"} by ${e.actor?.name ?? "someone"}` : `Assigned by ${e.actor?.name ?? "someone"}`,
        at: e.createdAt, href: `/dashboard/tasks?task=${e.task.id}`,
      })),
    ]
    return NextResponse.json(
      { items, counts: { approvals: approvalCount, overdue: overdueCount, dueToday: dueToday.length, assigned: handedOver.length }, total: approvalCount + overdueCount + dueToday.length + handedOver.length },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (error) {
    console.error("[me/pending-work] failed:", error)
    return NextResponse.json({ error: "Could not load pending work" }, { status: 500 })
  }
}
