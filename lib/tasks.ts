import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { appUrl, sendTemplate, usersAsRecipients } from "@/lib/mail/send"

/**
 * Shared task helpers. These live here rather than in a route file because Next only
 * allows route handlers and its own config exports from app/api/**\/route.ts.
 */

/** Fields a task row renders — never the whole record by default. */
export const taskSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  dueDate: true,
  completedAt: true,
  position: true,
  createdAt: true,
  updatedAt: true,
  postId: true,
  projectId: true,
  clientId: true,
  createdBy: { select: { id: true, name: true } },
  assignees: { select: { id: true, name: true, email: true, avatar: true } },
  // The post's project too, so a task attached to a post can show which project it is
  // for (older post tasks carry only a postId).
  post: { select: { id: true, title: true, project: { select: { id: true, name: true } } } },
  project: { select: { id: true, name: true } },
  client: { select: { id: true, name: true, company: true } },
} satisfies Prisma.TaskSelect

/**
 * Returns a human sentence when a referenced record does not exist, else null.
 * Every id from an untrusted caller goes through here, so a bad one becomes a 422
 * instead of a foreign-key 500.
 */
/**
 * Checks every record a task points at, and works out which project it belongs to.
 *
 * A task on a post belongs to that post's project. That used to be left to the caller,
 * so a task created with only a postId had no projectId and never appeared in the
 * project's task list. Now the project always follows the post, and a post paired with
 * a different project is refused instead of saved contradicting itself.
 *
 * Returns the projectId to store: undefined means "leave it as it is" (an edit that did
 * not touch the link), null means "not linked to a project".
 */
export async function validateTaskLinks(
  input: {
    assigneeIds?: number[]
    postId?: string | null
    projectId?: string | null
    clientId?: string | null
  },
  /** For an edit: the post the task is already on, if the edit does not change it. */
  existingPostId?: string | null,
  /** For an edit: people already on the task, who may stay even if since deactivated. */
  existingAssigneeIds: number[] = [],
): Promise<{ error: string } | { projectId: string | null | undefined }> {
  const postId = input.postId !== undefined ? input.postId : existingPostId
  const [assignees, post, project, client] = await Promise.all([
    input.assigneeIds?.length
      ? prisma.user.findMany({ where: { id: { in: input.assigneeIds } }, select: { id: true, name: true, isActive: true } })
      : [],
    postId ? prisma.post.findUnique({ where: { id: postId }, select: { id: true, projectId: true } }) : null,
    input.projectId
      ? prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true } })
      : null,
    input.clientId
      ? prisma.client.findUnique({ where: { id: input.clientId }, select: { id: true } })
      : null,
  ])

  if (input.assigneeIds?.length && assignees.length !== input.assigneeIds.length) {
    return { error: "One of those users no longer exists" }
  }
  // Deactivated people can't be given new work; someone already on the task may stay.
  const inactive = assignees.filter((u) => !u.isActive && !existingAssigneeIds.includes(u.id))
  if (inactive.length) {
    return { error: `${inactive.map((u) => u.name ?? "That person").join(", ")} ${inactive.length === 1 ? "is" : "are"} deactivated and can't be assigned` }
  }
  if (postId && !post) return { error: "That post no longer exists" }
  if (input.projectId && !project) return { error: "That project no longer exists" }
  if (input.clientId && !client) return { error: "That client no longer exists" }

  if (post) {
    if (input.projectId && input.projectId !== post.projectId) {
      return { error: "That post belongs to a different project" }
    }
    // Only report a project when the link is being set, so an unrelated edit leaves it.
    return { projectId: input.postId !== undefined || input.projectId !== undefined ? post.projectId : undefined }
  }
  return { projectId: input.projectId }
}

/**
 * Who may change a task, and how much.
 *
 *   - `tasks:update` — anyone holding it edits anything.
 *   - the assignees — may move status and report progress on work they were given.
 *   - whoever created it — may move status on work they handed out, so a manager can
 *     reopen something that was closed too early without needing the blanket permission.
 *
 * Returning the reason rather than a bare boolean lets the route explain the refusal.
 */
export function taskAccess(
  task: { createdById: number | null; assignees: { id: number }[] },
  userId: number,
  canManage: boolean,
): { level: "full" | "status" | "none"; reason: string } {
  if (canManage) return { level: "full", reason: "has tasks:update" }

  /**
   * The person who created a task may edit it.
   *
   * They used to get "status" only, so whoever raised a task could not fix its own
   * title, due date or assignees — the thing they had just written. Checked before
   * the assignee branch so a creator who is also assigned is not demoted to status.
   *
   * This is ownership, not a permission: it grants nothing on anybody else's task,
   * and the update schema has no createdById, so it cannot be used to take one over.
   */
  if (task.createdById === userId) return { level: "full", reason: "created this task" }

  // Being handed work comes with the ability to report on it, and nothing more.
  if (task.assignees.some((a) => a.id === userId)) return { level: "status", reason: "assignee" }

  return {
    level: "none",
    reason: "only the people assigned to this task, or whoever created it, can change it",
  }
}

/**
 * In-app notification (always) plus an email from a template (lib/mail/templates.ts).
 * Email is best-effort and never fails the request: a task must still get assigned when
 * mail is down. Each recipient gets their own message, sent from the actor's mailbox
 * when they have one; every attempt lands in the email log.
 */
async function notify(
  recipients: number[],
  payload: { title: string; message: string; link: string },
  email?: { key: string; vars: Record<string, string | number | null | undefined>; actorId?: number | null; taskId: string },
) {
  if (recipients.length === 0) return

  await prisma.notification.createMany({
    data: recipients.map((userId) => ({ ...payload, userId })),
  })

  if (!email) return
  try {
    const to = await usersAsRecipients(recipients)
    if (to.length === 0) return
    await sendTemplate({ key: email.key, to, vars: email.vars, actorId: email.actorId, entity: { type: "Task", id: email.taskId } })
  } catch (error) {
    console.error("[tasks] notification email failed:", error)
  }
}

const dueText = (d?: Date | null) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "No due date"
const statusText = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ")
const priorityText = (p?: string) => statusText(p ?? "MEDIUM")

/** Someone has been given work. Never notify a person of their own action. */
export async function notifyTaskAssignees(
  assigneeIds: number[],
  taskId: string,
  title: string,
  actorId: number,
  details?: { dueDate?: Date | null; priority?: string; assignedBy?: string | null },
) {
  const recipients = assigneeIds.filter((id) => id !== actorId)
  if (recipients.length === 0) return

  await notify(
    recipients,
    {
      title: "New task assigned",
      message: `You have been assigned: "${title}"`,
      link: `/dashboard/tasks?task=${taskId}`,
    },
    {
      key: "task.assigned",
      actorId,
      taskId,
      vars: {
        taskTitle: title,
        taskUrl: appUrl(`/dashboard/tasks?task=${taskId}`),
        dueDate: dueText(details?.dueDate),
        priority: priorityText(details?.priority),
        assignedBy: details?.assignedBy ?? "Someone",
      },
    },
  )
}

/**
 * A task moved. The people who care are the other assignees and whoever created it —
 * the person who made the change already knows.
 */
export async function notifyTaskStatusChange(
  taskId: string,
  title: string,
  from: string,
  to: string,
  actorId: number,
  actorName: string | null,
  audience: { assigneeIds: number[]; createdById: number | null },
) {
  const recipients = Array.from(
    new Set([...audience.assigneeIds, ...(audience.createdById ? [audience.createdById] : [])]),
  ).filter((id) => id !== actorId)

  await notify(
    recipients,
    {
      title: `Task ${to.toLowerCase().replace("_", " ")}`,
      message: `${actorName ?? "Someone"} moved "${title}" from ${from.toLowerCase()} to ${to.toLowerCase()}`,
      link: `/dashboard/tasks?task=${taskId}`,
    },
    {
      key: "task.status_changed",
      actorId,
      taskId,
      vars: {
        taskTitle: title,
        taskUrl: appUrl(`/dashboard/tasks?task=${taskId}`),
        fromStatus: statusText(from),
        toStatus: statusText(to),
        changedBy: actorName ?? "Someone",
      },
    },
  )
}

/** Overdue nudge, used by the reminder cron. */
export async function notifyTaskOverdue(task: {
  id: string
  title: string
  dueDate: Date | null
  assignees: { id: number }[]
  createdById: number | null
}) {
  const days = task.dueDate
    ? Math.max(1, Math.floor((Date.now() - new Date(task.dueDate).getTime()) / 86_400_000))
    : 0
  const recipients = Array.from(
    new Set([...task.assignees.map((a) => a.id), ...(task.createdById ? [task.createdById] : [])]),
  )

  await notify(
    recipients,
    {
      title: "Task overdue",
      message: `"${task.title}" was due ${days} day${days === 1 ? "" : "s"} ago`,
      link: `/dashboard/tasks?task=${task.id}`,
    },
    {
      key: "task.overdue",
      taskId: task.id,
      vars: {
        taskTitle: task.title,
        taskUrl: appUrl(`/dashboard/tasks?task=${task.id}`),
        dueDate: dueText(task.dueDate),
        daysOverdue: days,
      },
    },
  )
}
