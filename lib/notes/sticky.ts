import { z } from "zod"
import type { Session } from "next-auth"
import { prisma } from "@/lib/prisma"
import { can } from "@/lib/api-auth"

export const NOTE_COLORS = ["yellow", "pink", "blue", "green", "purple"] as const
export const MAX_NOTES = 30

const coord = z.number().int().min(0).max(10_000)
export const noteCreateSchema = z
  .object({
    /** Optional id made by the browser, so the note is usable before the server replies. */
    id: z.string().regex(/^[a-z0-9]{20,40}$/, "Invalid note id").optional(),
    text: z.string().max(2_000).default(""),
    color: z.enum(NOTE_COLORS).default("yellow"),
    taskId: z.string().min(1).max(40).nullable().optional(),
    x: coord.optional(),
    y: coord.optional(),
  })
  .strict()

/** No defaults here: a missing field means "leave it". */
export const noteUpdateSchema = z
  .object({
    text: z.string().max(2_000).optional(),
    color: z.enum(NOTE_COLORS).optional(),
    taskId: z.string().min(1).max(40).nullable().optional(),
    x: coord.optional(),
    y: coord.optional(),
    collapsed: z.boolean().optional(),
  })
  .strict()

export const NOTE_SELECT = {
  id: true, text: true, color: true, x: true, y: true, collapsed: true, updatedAt: true,
  task: { select: { id: true, title: true, status: true } },
} as const

/** A note may point at a task its owner created, is assigned to, or manages (tasks:update). */
export async function mayLinkTask(session: Session, userId: number, taskId: string): Promise<boolean> {
  const task = await prisma.task.findUnique({ where: { id: taskId }, select: { createdById: true, assignees: { where: { id: userId }, select: { id: true } } } })
  if (!task) return false
  if (task.createdById === userId || task.assignees.length > 0) return true
  return can(session, "tasks", "update")
}
