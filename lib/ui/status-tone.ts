/**
 * One meaning per colour, everywhere (dashboard, projects, tasks, posts):
 *
 *   success — done, approved, published        info    — in progress, active, scheduled
 *   warning — waiting on someone, due soon      danger  — overdue, rejected, blocked
 *   neutral — draft, inactive, cancelled        accent  — a highlighted selection
 *
 * Pair these with `<Badge variant={tone}>` (same names, "danger" → "destructive"), or use
 * `toneClasses` for custom chips. Text shades meet WCAG AA on their tinted backgrounds.
 * A colour never carries meaning alone: every chip also has a label.
 */
export type Tone = "success" | "info" | "warning" | "danger" | "neutral"

export const toneClasses: Record<Tone, string> = {
  success: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 dark:bg-emerald-500/20",
  info: "border-blue-500/20 bg-blue-500/10 text-blue-700 dark:text-blue-400 dark:bg-blue-500/20",
  warning: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-400 dark:bg-amber-500/20",
  danger: "border-destructive/20 bg-destructive/10 text-destructive dark:bg-destructive/20",
  neutral: "border-border/60 bg-muted/60 text-muted-foreground",
}

/** Solid dot / bar colour for the same tones (progress segments, legend swatches). */
export const toneFill: Record<Tone, string> = {
  success: "bg-emerald-500",
  info: "bg-blue-500",
  warning: "bg-amber-500",
  danger: "bg-destructive",
  neutral: "bg-muted-foreground/40",
}

export const badgeVariant = (t: Tone) => (t === "danger" ? "destructive" : t)

export const TASK_STATUS_TONE: Record<string, Tone> = {
  TODO: "neutral",
  IN_PROGRESS: "info",
  BLOCKED: "danger",
  DONE: "success",
  CANCELLED: "neutral",
}
export const TASK_STATUS_LABEL: Record<string, string> = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  BLOCKED: "Blocked",
  DONE: "Done",
  CANCELLED: "Cancelled",
}

export const PRIORITY_TONE: Record<string, Tone> = { URGENT: "danger", HIGH: "warning", MEDIUM: "info", LOW: "neutral" }

/** Post workflow stages (lib/posts/workflow-rules.ts stageOf). */
export const STAGE_TONE: Record<string, Tone> = {
  DRAFT: "neutral",
  PENDING_APPROVAL: "warning",
  CHANGES_REQUESTED: "warning",
  REJECTED: "danger",
  PENDING_CLIENT: "warning",
  READY_TO_SCHEDULE: "success",
  SCHEDULED: "info",
  PUBLISHED: "success",
  CANCELLED: "neutral",
}

export const HEALTH_TONE: Record<string, Tone> = { on_track: "info", due_soon: "warning", attention: "danger", inactive: "neutral" }
