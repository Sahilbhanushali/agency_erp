import type { Prisma } from "@prisma/client"
import type { Session } from "next-auth"
import { prisma } from "@/lib/prisma"
import { can, contentScope } from "@/lib/api-auth"
import { dayBounds } from "@/lib/tasks/due"
import { postsAttachedTo } from "@/lib/posts/workflow"

/**
 * What the reminder popup shows one person, built from their own work and the work they
 * hand out — never anybody else's.
 *
 *   mine    — tasks assigned to them and posts they have to work on. Stays until the
 *             task is done or the post moves on; the popup can only snooze it.
 *   decide  — posts waiting for their approval.
 *   updates — news about work they created or a project they manage: finished, blocked,
 *             gone overdue, or the client answered. Informational; can be marked seen.
 */
export type ReminderGroup = "mine" | "decide" | "updates"
export type ReminderKind =
  | "task_overdue" | "task_due_today" | "task_due_soon" | "task_new" | "task_handover"
  | "post_changes" | "post_draft"
  | "approval"
  | "update_done" | "update_blocked" | "update_overdue" | "update_client"

export interface ReminderAction {
  /** "status" changes the task in place; "open" goes to the item. */
  type: "status" | "open"
  label: string
  status?: "IN_PROGRESS" | "DONE"
}

export interface Reminder {
  /** Stable for the same situation, so "seen" survives a refresh but not a new event. */
  key: string
  group: ReminderGroup
  kind: ReminderKind
  title: string
  /** Project · client, or similar — what the item belongs to. */
  context: string | null
  /** One sentence on why it is here. */
  detail: string
  at: string | null
  href: string
  urgent: boolean
  taskId?: string
  actions: ReminderAction[]
}

export interface ReminderFeed {
  items: Reminder[]
  counts: Record<ReminderGroup, number> & { overdue: number; approvals: number }
  /** True when a group had more than it shows; the popup links to the full list. */
  more: { overdue: boolean; approvals: boolean; teamOverdue: number }
  /**
   * What is waiting on this person, per sidebar module: their open task reminders, posts
   * they have to work on, and posts waiting for their approval. The tab title adds these up.
   */
  modules: { tasks: number; posts: number; approvals: number }
}

const TAKE = 6
const UPDATE_WINDOW_DAYS = 3
const open: Prisma.TaskWhereInput = { status: { notIn: ["DONE", "CANCELLED"] } }

const fmtDay = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })
const daysLate = (due: Date, startOfToday: Date) => Math.max(1, Math.ceil((startOfToday.getTime() - due.getTime()) / 86_400_000))

type TaskRow = {
  id: string
  title: string
  status: string
  dueDate: Date | null
  priority: string
  project: { name: string; client: { name: string } | null } | null
  post: { title: string } | null
}
const TASK_SELECT = {
  id: true, title: true, status: true, dueDate: true, priority: true,
  project: { select: { name: true, client: { select: { name: true } } } },
  post: { select: { title: true } },
} satisfies Prisma.TaskSelect

const taskContext = (t: TaskRow) => [t.post?.title, t.project?.name, t.project?.client?.name].filter(Boolean).slice(0, 2).join(" · ") || null
const taskActions = (t: Pick<TaskRow, "status">): ReminderAction[] =>
  t.status === "TODO"
    ? [{ type: "status", label: "Start", status: "IN_PROGRESS" }, { type: "status", label: "Mark done", status: "DONE" }]
    : [{ type: "status", label: "Mark done", status: "DONE" }]
const taskHref = (id: string) => `/dashboard/tasks?task=${id}`
const postHref = (id: string) => `/dashboard/projects/posts/${id}`

export async function reminderFeed(session: Session, me: number): Promise<ReminderFeed> {
  const now = new Date()
  const { startOfToday, startOfTomorrow } = dayBounds(now)
  const soonEnd = new Date(startOfTomorrow.getTime() + 2 * 86_400_000)
  const since = new Date(now.getTime() - UPDATE_WINDOW_DAYS * 86_400_000)
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000)

  const [canTasks, canPosts, canApprove, scope] = await Promise.all([
    can(session, "tasks", "read"),
    can(session, "posts", "read"),
    can(session, "posts", "approve"),
    contentScope(session),
  ])

  const mineOpen: Prisma.TaskWhereInput = { ...open, assignees: { some: { id: me } } }
  // Work this person handed out or answers for: tasks they created, or on a project they manage.
  const myLead: Prisma.TaskWhereInput = { OR: [{ createdById: me }, { project: { managerId: me } }] }
  const myPosts: Prisma.PostWhereInput = { OR: [{ assignedToId: me }, { assignedUsers: { some: { id: me } } }] }
  const approvalWhere: Prisma.PostWhereInput = { status: { in: ["SUBMITTED", "RESUBMITTED"] }, ...(scope === "all" ? {} : postsAttachedTo(me)) }
  const none = Promise.resolve([] as never[])
  const zero = Promise.resolve(0)

  const [
    overdue, overdueCount, dueToday, dueSoon, assigned,
    postsToWork,
    approvals, approvalCount,
    finished, blocked, teamOverdue, teamOverdueCount, clientAnswers,
  ] = await Promise.all([
    canTasks ? prisma.task.findMany({ where: { ...mineOpen, dueDate: { lt: startOfToday } }, orderBy: { dueDate: "asc" }, take: TAKE, select: TASK_SELECT }) : none,
    canTasks ? prisma.task.count({ where: { ...mineOpen, dueDate: { lt: startOfToday } } }) : zero,
    canTasks ? prisma.task.findMany({ where: { ...mineOpen, dueDate: { gte: startOfToday, lt: startOfTomorrow } }, orderBy: { dueDate: "asc" }, take: TAKE, select: TASK_SELECT }) : none,
    canTasks ? prisma.task.findMany({ where: { ...mineOpen, dueDate: { gte: startOfTomorrow, lt: soonEnd } }, orderBy: { dueDate: "asc" }, take: TAKE, select: TASK_SELECT }) : none,
    // Assigned or handed over to me by someone else this week, and not started yet.
    canTasks
      ? prisma.taskEvent.findMany({
          where: { type: "ASSIGNED", userId: me, createdAt: { gte: weekAgo }, NOT: { actorId: me }, task: { status: "TODO", assignees: { some: { id: me } } } },
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: {
            id: true, createdAt: true,
            actor: { select: { name: true } },
            task: { select: { ...TASK_SELECT, events: { where: { type: "UNASSIGNED", createdAt: { gte: weekAgo } }, orderBy: { createdAt: "desc" }, take: 1, select: { user: { select: { name: true } } } } } },
          },
        })
      : none,
    // Posts assigned to me that are waiting on my work: drafts, changes asked, rejected.
    canPosts
      ? prisma.post.findMany({
          where: { ...myPosts, status: { in: ["DRAFT", "NEEDS_MINOR_CHANGE", "REJECTED"] } },
          orderBy: { updatedAt: "desc" },
          take: TAKE,
          select: {
            id: true, title: true, status: true, updatedAt: true, scheduledAt: true,
            project: { select: { name: true, client: { select: { name: true } } } },
            statusChanges: {
              where: { action: { in: ["REJECT", "REQUEST_CHANGES", "CLIENT_REQUEST_CHANGES"] } },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { reason: true, actorName: true, actorType: true, createdAt: true, actor: { select: { name: true } } },
            },
          },
        })
      : none,
    canApprove
      ? prisma.post.findMany({
          where: approvalWhere,
          orderBy: { updatedAt: "asc" },
          take: TAKE,
          select: { id: true, title: true, updatedAt: true, project: { select: { name: true, client: { select: { name: true } } } }, createdBy: { select: { name: true } } },
        })
      : none,
    canApprove ? prisma.post.count({ where: approvalWhere }) : zero,
    // Updates on work I lead, done by someone else.
    canTasks
      ? prisma.taskEvent.findMany({
          where: { type: "COMPLETED", createdAt: { gte: since }, NOT: { actorId: me }, task: myLead },
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, createdAt: true, actor: { select: { name: true } }, task: { select: TASK_SELECT } },
        })
      : none,
    canTasks
      ? prisma.taskEvent.findMany({
          where: { type: "STATUS_CHANGED", toValue: "BLOCKED", createdAt: { gte: since }, NOT: { actorId: me }, task: { ...myLead, status: "BLOCKED" } },
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, createdAt: true, actor: { select: { name: true } }, task: { select: TASK_SELECT } },
        })
      : none,
    canTasks
      ? prisma.task.findMany({
          where: { ...open, ...myLead, dueDate: { lt: startOfToday }, assignees: { some: { NOT: { id: me } } } },
          orderBy: { dueDate: "asc" },
          take: TAKE,
          select: { ...TASK_SELECT, assignees: { select: { name: true }, take: 3 } },
        })
      : none,
    canTasks ? prisma.task.count({ where: { ...open, ...myLead, dueDate: { lt: startOfToday }, assignees: { some: { NOT: { id: me } } } } }) : zero,
    canPosts
      ? prisma.postStatusChange.findMany({
          where: {
            action: { in: ["CLIENT_APPROVE", "CLIENT_REQUEST_CHANGES"] },
            createdAt: { gte: since },
            post: { OR: [{ createdById: me }, { project: { managerId: me } }] },
          },
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, action: true, reason: true, actorName: true, createdAt: true, post: { select: { id: true, title: true, project: { select: { name: true } } } } },
        })
      : none,
  ])

  const items: Reminder[] = []
  const seenTasks = new Set<string>()
  const pushTask = (t: TaskRow, r: Omit<Reminder, "group" | "title" | "context" | "href" | "taskId" | "actions">) => {
    if (seenTasks.has(t.id)) return
    seenTasks.add(t.id)
    items.push({ ...r, group: "mine", title: t.title, context: taskContext(t), href: taskHref(t.id), taskId: t.id, actions: taskActions(t) })
  }

  // ── Mine ──
  for (const t of overdue) {
    const late = daysLate(t.dueDate!, startOfToday)
    pushTask(t, { key: `t-od:${t.id}`, kind: "task_overdue", detail: `${late} day${late === 1 ? "" : "s"} overdue — was due ${fmtDay(t.dueDate!)}`, at: t.dueDate!.toISOString(), urgent: true })
  }
  for (const t of dueToday) {
    pushTask(t, { key: `t-dt:${t.id}`, kind: "task_due_today", detail: t.status === "IN_PROGRESS" ? "Due today · in progress" : "Due today · not started", at: t.dueDate!.toISOString(), urgent: true })
  }
  for (const e of assigned) {
    const from = e.task.events[0]?.user?.name
    pushTask(e.task, {
      key: `t-new:${e.id}`,
      kind: from ? "task_handover" : "task_new",
      detail: from ? `Handed over from ${from} by ${e.actor?.name ?? "someone"}` : `Assigned by ${e.actor?.name ?? "someone"}${e.task.dueDate ? ` · due ${fmtDay(e.task.dueDate)}` : ""}`,
      at: e.createdAt.toISOString(),
      urgent: false,
    })
  }
  for (const t of dueSoon) {
    pushTask(t, { key: `t-soon:${t.id}`, kind: "task_due_soon", detail: `Due ${fmtDay(t.dueDate!)}${t.status === "TODO" ? " · not started" : ""}`, at: t.dueDate!.toISOString(), urgent: false })
  }
  for (const p of postsToWork) {
    const ask = p.statusChanges[0]
    const who = ask ? (ask.actor?.name ?? ask.actorName ?? (ask.actorType === "CLIENT" ? "the client" : "a reviewer")) : null
    const changes = p.status !== "DRAFT"
    items.push({
      key: `p-work:${p.id}:${p.status}:${ask?.createdAt.getTime() ?? 0}`,
      group: "mine",
      kind: changes ? "post_changes" : "post_draft",
      title: p.title,
      context: [p.project.name, p.project.client?.name].filter(Boolean).join(" · ") || null,
      detail: changes
        ? `${p.status === "REJECTED" ? "Rejected" : "Changes requested"}${who ? ` by ${who}` : ""}${ask?.reason ? `: “${ask.reason.slice(0, 120)}”` : ""}`
        : `Draft assigned to you${p.scheduledAt ? ` · goes out ${fmtDay(p.scheduledAt)}` : ""} — finish and submit it`,
      at: (ask?.createdAt ?? p.updatedAt).toISOString(),
      href: postHref(p.id),
      urgent: changes,
      actions: [{ type: "open", label: changes ? "Fix it" : "Open" }],
    })
  }

  // ── Decide ──
  for (const p of approvals) {
    const days = Math.floor((now.getTime() - p.updatedAt.getTime()) / 86_400_000)
    items.push({
      key: `ap:${p.id}:${p.updatedAt.getTime()}`,
      group: "decide",
      kind: "approval",
      title: p.title,
      context: [p.project.name, p.project.client?.name].filter(Boolean).join(" · ") || null,
      detail: `${p.createdBy?.name ? `From ${p.createdBy.name} · ` : ""}waiting ${days <= 0 ? "since today" : `${days} day${days === 1 ? "" : "s"}`}`,
      at: p.updatedAt.toISOString(),
      href: postHref(p.id),
      urgent: days >= 2,
      actions: [{ type: "open", label: "Review" }],
    })
  }

  // ── Updates ──
  for (const e of finished) {
    items.push({
      key: `u-done:${e.id}`, group: "updates", kind: "update_done",
      title: e.task.title, context: taskContext(e.task),
      detail: `${e.actor?.name ?? "Someone"} marked it done`,
      at: e.createdAt.toISOString(), href: taskHref(e.task.id), urgent: false, actions: [],
    })
  }
  for (const e of blocked) {
    items.push({
      key: `u-blk:${e.id}`, group: "updates", kind: "update_blocked",
      title: e.task.title, context: taskContext(e.task),
      detail: `${e.actor?.name ?? "Someone"} is blocked — they need something to continue`,
      at: e.createdAt.toISOString(), href: taskHref(e.task.id), urgent: true, actions: [{ type: "open", label: "Unblock" }],
    })
  }
  for (const t of teamOverdue) {
    const late = daysLate(t.dueDate!, startOfToday)
    const who = t.assignees.map((a) => a.name).filter(Boolean).join(", ")
    items.push({
      // Keyed by day so it comes back each morning while it stays overdue.
      key: `u-od:${t.id}:${startOfToday.getTime()}`, group: "updates", kind: "update_overdue",
      title: t.title, context: taskContext(t),
      detail: `${who || "Assignee"} · ${late} day${late === 1 ? "" : "s"} overdue`,
      at: t.dueDate!.toISOString(), href: taskHref(t.id), urgent: late >= 2, actions: [{ type: "open", label: "Follow up" }],
    })
  }
  for (const c of clientAnswers) {
    const ok = c.action === "CLIENT_APPROVE"
    items.push({
      key: `u-cl:${c.id}`, group: "updates", kind: "update_client",
      title: c.post.title, context: c.post.project.name,
      detail: ok ? `${c.actorName ?? "The client"} approved it` : `${c.actorName ?? "The client"} asked for changes${c.reason ? `: “${c.reason.slice(0, 120)}”` : ""}`,
      at: c.createdAt.toISOString(), href: postHref(c.post.id), urgent: !ok, actions: [{ type: "open", label: ok ? "Schedule" : "See changes" }],
    })
  }

  const counts = {
    mine: items.filter((i) => i.group === "mine").length,
    decide: items.filter((i) => i.group === "decide").length,
    updates: items.filter((i) => i.group === "updates").length,
    overdue: overdueCount,
    approvals: approvalCount,
  }
  const mine = items.filter((i) => i.group === "mine")
  const modules = {
    // Overdue tasks are fetched TAKE at a time; the rest are counted, not listed.
    tasks: mine.filter((i) => i.taskId).length + Math.max(0, overdueCount - overdue.length),
    posts: mine.filter((i) => !i.taskId).length,
    approvals: approvalCount,
  }
  return { items, counts, modules, more: { overdue: overdueCount > overdue.length, approvals: approvalCount > approvals.length, teamOverdue: teamOverdueCount } }
}
