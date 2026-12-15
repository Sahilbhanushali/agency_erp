import { canLinkPost } from "@/lib/posts/events"
import { dayBounds } from "@/lib/tasks/due"
import { type NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { diffTaskEvents, recordTaskEvents, snapshotOf } from "@/lib/tasks/events"
import { notifyTaskAssignees, taskSelect, validateTaskLinks } from "@/lib/tasks"
import { TASK_PRIORITIES, TASK_STATUSES, taskSchema } from "@/lib/validation/task"
import { clientIp } from "@/lib/rate-limit"

export const dynamic = "force-dynamic"

/**
 * List tasks. Filters: `?status=`, `?priority=`, `?assigneeId=`, `?postId=`,
 * `?projectId=`, `?clientId=`, `?search=`, `?mine=1` (assigned to me),
 * `?createdByMe=1` (assigned by me), `?overdue=1`, `?due=overdue|today|week|none`,
 * and `?standalone=1` for internal tasks with no linked record.
 * Paged with `?page=` and `?limit=` (max 200).
 *
 * Only View-tasks is required: anyone who can open the module can read the board.
 */
const TASK_SORTS = ["dueDate", "priority", "status", "title", "createdAt", "updatedAt", "completedAt"] as const
function taskOrder(sort: string | null, dir: string | null): Prisma.TaskOrderByWithRelationInput[] {
  const d = dir === "desc" ? "desc" : "asc"
  if (!sort || !(TASK_SORTS as readonly string[]).includes(sort)) {
    return [{ position: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }]
  }
  // Undated tasks go last whichever way due dates are sorted.
  const primary =
    sort === "dueDate" || sort === "completedAt" ? { [sort]: { sort: d, nulls: "last" } } : { [sort]: d }
  return [primary as Prisma.TaskOrderByWithRelationInput, { createdAt: "desc" }]
}

export async function GET(request: NextRequest) {
  const auth = await requireCan("tasks", "read")
  if (!auth.ok) return auth.response

  try {
    const query = request.nextUrl.searchParams
    const page = Math.max(1, Number(query.get("page")) || 1)
    const limit = Math.min(200, Math.max(1, Number(query.get("limit")) || 100))
    const status = query.get("status")
    const priority = query.get("priority")
    const assigneeId = Number(query.get("assigneeId"))
    const search = query.get("search")?.trim()
    const due = query.get("due")
    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const endOfToday = new Date(startOfToday.getTime() + 86_400_000)
    /** Due-date ranges, filtered in the database rather than in the browser. */
    const dueFilter: Prisma.TaskWhereInput =
      due === "overdue"
        ? { dueDate: { lt: dayBounds(now).startOfToday }, status: { notIn: ["DONE", "CANCELLED"] } }
        : due === "today"
          ? { dueDate: { gte: startOfToday, lt: endOfToday } }
          : due === "week"
            ? { dueDate: { gte: startOfToday, lt: new Date(startOfToday.getTime() + 7 * 86_400_000) } }
            : due === "none"
              ? { dueDate: null }
              : {}

    // ?month=YYYY-MM: the work of that month, for every status — due in the month, or
    // (no due date) created in it, or completed in it. Keeps the board to one month instead
    // of every task ever. (?finishedIn= is the older name, still accepted.)
    const monthParam = query.get("month") ?? query.get("finishedIn")
    const monthMatch = monthParam?.match(/^(\d{4})-(\d{2})$/)
    const monthFrom = monthMatch ? new Date(Number(monthMatch[1]), Number(monthMatch[2]) - 1, 1) : null
    const monthTo = monthMatch ? new Date(Number(monthMatch[1]), Number(monthMatch[2]), 1) : null
    const finishedFilter: Prisma.TaskWhereInput =
      monthFrom && monthTo
        ? {
            OR: [
              { dueDate: { gte: monthFrom, lt: monthTo } },
              { dueDate: null, createdAt: { gte: monthFrom, lt: monthTo } },
              { completedAt: { gte: monthFrom, lt: monthTo } },
            ],
          }
        : {}

    const where: Prisma.TaskWhereInput = {
      ...dueFilter,
      ...(status && TASK_STATUSES.includes(status as (typeof TASK_STATUSES)[number])
        ? { status: status as (typeof TASK_STATUSES)[number] }
        : {}),
      ...(priority && TASK_PRIORITIES.includes(priority as (typeof TASK_PRIORITIES)[number])
        ? { priority: priority as (typeof TASK_PRIORITIES)[number] }
        : {}),
      ...(query.get("postId") ? { postId: query.get("postId")! } : {}),
      // Tasks on the project itself or on any of its posts. Tasks created on a post
      // before projectId was derived from it have only a postId, and were invisible here.
      // Several conditions need their own OR, so they are collected in one AND list —
      // spreading two `AND` keys into one object silently dropped the first.
      AND: [
        ...(query.get("projectId")
          ? [{ OR: [{ projectId: query.get("projectId")! }, { post: { projectId: query.get("projectId")! } }] }]
          : []),
        finishedFilter,
      ],
      ...(query.get("clientId") ? { clientId: query.get("clientId")! } : {}),
      // A standalone task is one with no linked record at all.
      ...(query.get("standalone") === "1"
        ? { postId: null, projectId: null, clientId: null }
        : {}),
      ...(query.get("mine") === "1"
        ? { assignees: { some: { id: auth.userId } } }
        : Number.isFinite(assigneeId) && assigneeId > 0
          ? { assignees: { some: { id: assigneeId } } }
          : {}),
      // Work this person handed out, as opposed to work handed to them.
      ...(query.get("createdByMe") === "1" ? { createdById: auth.userId } : {}),
      // Overdue means past due and not yet finished — a done task is never overdue.
      ...(query.get("overdue") === "1"
        ? { dueDate: { lt: dayBounds().startOfToday }, status: { notIn: ["DONE", "CANCELLED"] } }
        : {}),
      ...(search
        ? { OR: [{ title: { contains: search } }, { description: { contains: search } }] }
        : {}),
    }

    const [tasks, total] = await Promise.all([
      prisma.task.findMany({
        where,
        select: taskSelect,
        // Board order by default: column position, then soonest due, then newest.
        // Lists (e.g. a project's Tasks tab) may ask for ?sort=&dir= instead.
        orderBy: taskOrder(query.get("sort"), query.get("dir")),
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.task.count({ where }),
    ])

    // With a month selected, unfinished work due before it would otherwise vanish from
    // view; report how much so the board can offer to show it.
    const earlierOverdue =
      monthFrom
        ? await prisma.task.count({
            where: {
              ...where,
              AND: [...((where.AND as Prisma.TaskWhereInput[]) ?? []).filter((c) => c !== finishedFilter), { dueDate: { lt: monthFrom } }, { status: { notIn: ["DONE", "CANCELLED"] } }],
            },
          })
        : 0

    return NextResponse.json({ tasks, total, page, limit, earlierOverdue })
  } catch (error) {
    console.error("[tasks] list failed:", error)
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCan("tasks", "create")
  if (!auth.ok) return auth.response

  try {
    const parsed = taskSchema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid input", details: parsed.error.flatten().fieldErrors },
        { status: 422 },
      )
    }
    const input = parsed.data

    // Every reference from an untrusted caller is checked before the write, so a bad id
    // becomes a 422 instead of a foreign-key 500.
    // A task may only be attached to a post its author can see.
    if (input.postId && !(await canLinkPost(auth.session, auth.userId, input.postId))) {
      return NextResponse.json({ error: "You can't link a task to that post" }, { status: 422 })
    }
    const links = await validateTaskLinks(input)
    if ("error" in links) return NextResponse.json({ error: links.error }, { status: 422 })

    // New tasks go to the top of their column.
    const first = await prisma.task.findFirst({
      where: { status: input.status },
      orderBy: { position: "asc" },
      select: { position: true },
    })

    const task = await prisma.task.create({
      data: {
        title: input.title,
        description: input.description,
        status: input.status,
        priority: input.priority,
        dueDate: input.dueDate,
        completedAt: input.status === "DONE" ? new Date() : null,
        position: (first?.position ?? 0) - 1,
        createdById: auth.userId,
        postId: input.postId,
        // Follows the post when there is one, so post tasks always show on their project.
        projectId: links.projectId ?? null,
        clientId: input.clientId,
        assignees: { connect: input.assigneeIds.map((id) => ({ id })) },
      },
      select: taskSelect,
    })

    await recordTaskEvents(diffTaskEvents(task.id, null, snapshotOf(task), auth.userId))

    await notifyTaskAssignees(input.assigneeIds, task.id, task.title, auth.userId, {
      dueDate: task.dueDate,
      priority: task.priority,
      assignedBy: auth.session.user?.name ?? null,
    })

    await logAuditAction({
      userId: String(auth.userId),
      action: "CREATE",
      entityType: "Task",
      entityId: task.id,
      newValues: JSON.stringify({ title: task.title, assignees: input.assigneeIds }),
      ipAddress: clientIp(request.headers) || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    })

    return NextResponse.json({ task }, { status: 201 })
  } catch (error) {
    console.error("[tasks] create failed:", error)
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
