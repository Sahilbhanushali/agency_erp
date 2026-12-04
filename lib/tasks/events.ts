import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"

/**
 * Task history (the TaskEvent table). Reports attribute work and time from these rows:
 * who held a task when, when it was completed — and whether it was later reopened —
 * and how its due date moved. Every route that changes a task records events here.
 */
export type TaskEventType =
  | "CREATED"
  | "ASSIGNED"
  | "UNASSIGNED"
  | "STATUS_CHANGED"
  | "DUE_DATE_CHANGED"
  | "COMPLETED"
  | "REOPENED"

export interface TaskSnapshot {
  status: string
  dueDate: Date | null
  assigneeIds: number[]
}

export interface TaskEventInput {
  taskId: string
  type: TaskEventType
  userId?: number | null
  actorId?: number | null
  fromValue?: string | null
  toValue?: string | null
}

const iso = (d: Date | null) => (d ? d.toISOString() : null)

/** The events that turn `before` into `after` (pure; `before` null means just created). */
export function diffTaskEvents(
  taskId: string,
  before: TaskSnapshot | null,
  after: TaskSnapshot,
  actorId: number | null,
): TaskEventInput[] {
  const events: TaskEventInput[] = []
  const add = (e: Omit<TaskEventInput, "taskId" | "actorId">) => events.push({ taskId, actorId, ...e })

  if (!before) {
    add({ type: "CREATED", toValue: after.status })
    for (const id of after.assigneeIds) add({ type: "ASSIGNED", userId: id })
    if (after.dueDate) add({ type: "DUE_DATE_CHANGED", toValue: iso(after.dueDate) })
    if (after.status === "DONE") add({ type: "COMPLETED" })
    return events
  }

  const was = new Set(before.assigneeIds)
  const now = new Set(after.assigneeIds)
  for (const id of after.assigneeIds) if (!was.has(id)) add({ type: "ASSIGNED", userId: id })
  for (const id of before.assigneeIds) if (!now.has(id)) add({ type: "UNASSIGNED", userId: id })

  if (iso(before.dueDate) !== iso(after.dueDate)) {
    add({ type: "DUE_DATE_CHANGED", fromValue: iso(before.dueDate), toValue: iso(after.dueDate) })
  }

  if (before.status !== after.status) {
    add({ type: "STATUS_CHANGED", fromValue: before.status, toValue: after.status })
    if (after.status === "DONE") add({ type: "COMPLETED" })
    if (before.status === "DONE") add({ type: "REOPENED", toValue: after.status })
  }
  return events
}

type Tx = Prisma.TransactionClient | typeof prisma

/** Writes events; a history failure is logged, never allowed to fail the user's change. */
export async function recordTaskEvents(events: TaskEventInput[], tx: Tx = prisma) {
  if (events.length === 0) return
  try {
    await tx.taskEvent.createMany({ data: events })
  } catch (error) {
    console.error("[task-events] could not record history:", error)
  }
}

export const snapshotOf = (task: {
  status: string
  dueDate: Date | string | null
  assignees: { id: number | string }[]
}): TaskSnapshot => ({
  status: task.status,
  dueDate: task.dueDate ? new Date(task.dueDate) : null,
  assigneeIds: task.assignees.map((a) => Number(a.id)),
})
