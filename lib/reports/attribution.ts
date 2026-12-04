/**
 * Turns a task (and its TaskEvent history) or a post into WorkRows — one per person who
 * held it. Pure, so the attribution policy is unit-tested (attribution.test.mjs).
 *
 * Attribution policy (docs/reports/metric-definitions.md §Attribution):
 *  - Each person is credited for the time they held the item.
 *  - Completion goes to whoever held it when it was first completed.
 *  - Someone it was taken from before completion is NOT charged with it (reassignedAway).
 *  - With several assignees at completion, each gets the completion (shared = true);
 *    company totals count the item once.
 *  - Items from before history was recorded use their current assignees and creation
 *    time, flagged assignedAtIsProxy.
 */
import type { Priority, WorkRow } from "./metrics.ts"

export interface TaskEventLike {
  type: string
  userId: number | null
  fromValue: string | null
  toValue: string | null
  createdAt: Date
}

export interface TaskLike {
  id: string
  title: string
  status: string
  priority: string
  dueDate: Date | null
  completedAt: Date | null
  createdAt: Date
  projectId: string | null
  projectName: string | null
  clientName: string | null
  assigneeIds: number[]
  events: TaskEventLike[]
}

const PRIORITIES = new Set(["LOW", "MEDIUM", "HIGH", "URGENT"])
const asPriority = (p: string | null | undefined): Priority | null => (p && PRIORITIES.has(p) ? (p as Priority) : null)

export function taskRows(task: TaskLike): WorkRow[] {
  const events = [...task.events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  const hasAssignmentHistory = events.some((e) => e.type === "ASSIGNED" || e.type === "UNASSIGNED")
  const firstCompletion = events.find((e) => e.type === "COMPLETED")?.createdAt ?? (task.status === "DONE" ? task.completedAt : null)
  const started = events.find((e) => e.type === "STATUS_CHANGED" && e.toValue === "IN_PROGRESS")?.createdAt ?? null
  const reopenedCount = events.length ? events.filter((e) => e.type === "REOPENED").length : null
  const cancelled = task.status === "CANCELLED"

  // Holding intervals per person.
  const intervals = new Map<number, { from: Date; to: Date | null; proxy: boolean }[]>()
  if (hasAssignmentHistory) {
    for (const e of events) {
      if (!e.userId) continue
      const list = intervals.get(e.userId) ?? []
      if (e.type === "ASSIGNED") list.push({ from: e.createdAt, to: null, proxy: false })
      if (e.type === "UNASSIGNED") {
        const open = [...list].reverse().find((i) => i.to === null)
        if (open) open.to = e.createdAt
      }
      intervals.set(e.userId, list)
    }
  } else {
    for (const id of task.assigneeIds) intervals.set(id, [{ from: task.createdAt, to: null, proxy: true }])
  }

  const rows: WorkRow[] = []
  const holdersAtCompletion = firstCompletion
    ? [...intervals.entries()].filter(([, list]) => list.some((i) => i.from <= firstCompletion && (!i.to || i.to >= firstCompletion))).length
    : 0

  for (const [userId, list] of intervals) {
    if (!list.length) continue
    const first = list[0]
    const last = list[list.length - 1]
    const heldAtCompletion = !!firstCompletion && list.some((i) => i.from <= firstCompletion && (!i.to || i.to >= firstCompletion))
    const stillHolds = last.to === null
    rows.push({
      itemId: task.id,
      source: "task",
      title: task.title,
      url: `/dashboard/tasks?task=${task.id}`,
      projectId: task.projectId,
      projectName: task.projectName,
      clientName: task.clientName,
      priority: asPriority(task.priority),
      assigneeId: userId,
      shared: (firstCompletion ? holdersAtCompletion : intervals.size) > 1,
      assignedAt: first.from,
      assignedAtIsProxy: first.proxy,
      reassignedAway: !heldAtCompletion && !stillHolds,
      dueAt: task.dueDate,
      startedAt: started,
      completedAt: heldAtCompletion ? firstCompletion : null,
      cancelled,
      blocked: task.status === "BLOCKED",
      reworkCount: null, // standalone tasks have no review step
      reopenedCount,
    })
  }
  return rows
}

export interface PostLike {
  id: string
  title: string
  status: string
  priority: string | null
  designDueDate: Date | null
  createdAt: Date
  projectId: string
  projectName: string | null
  clientName: string | null
  assigneeIds: number[]
  /** userId → when the design assignment was recorded (PostAssignment). */
  assignedAtByUser: Map<number, Date>
  /** First design delivery (submission), from the workflow timeline or approval flow. */
  firstDeliveredAt: Date | null
  /** Rejections / change requests; null when the post has no recorded review history. */
  reworkCount: number | null
}

/** A post is a designer's deliverable: "completed" means first delivered for review. */
export function postRows(post: PostLike): WorkRow[] {
  const ids = [...new Set(post.assigneeIds)]
  return ids.map((userId) => {
    const recorded = post.assignedAtByUser.get(userId)
    return {
      itemId: `post:${post.id}`,
      source: "post" as const,
      title: post.title,
      url: `/dashboard/projects/posts/${post.id}`,
      projectId: post.projectId,
      projectName: post.projectName,
      clientName: post.clientName,
      priority: asPriority(post.priority),
      assigneeId: userId,
      shared: ids.length > 1,
      assignedAt: recorded ?? post.createdAt,
      assignedAtIsProxy: !recorded,
      reassignedAway: false, // post reassignment is not recorded; current assignees only
      dueAt: post.designDueDate,
      startedAt: null,
      completedAt: post.firstDeliveredAt,
      cancelled: post.status === "CANCELLED",
      blocked: false,
      reworkCount: post.reworkCount,
      reopenedCount: null,
    }
  })
}
