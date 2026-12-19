import { z } from "zod"

/**
 * Content calendar: shared, browser-safe definitions. A plan row IS a post (a DRAFT on its
 * date with hook, visual direction and outline), so the calendar never keeps a second copy
 * of anything; rules, sources and ideas are the calendar's own tables.
 */

/** Formats a planner picks from, mapped onto the post types the rest of the app uses. */
export const PLAN_FORMATS = [
  { value: "CAROUSEL", label: "Carousel" },
  { value: "PHOTO", label: "Static" },
  { value: "REEL", label: "Reel" },
  { value: "STORY", label: "Story" },
] as const
export type PlanFormat = (typeof PLAN_FORMATS)[number]["value"]
const FORMAT_VALUES = PLAN_FORMATS.map((f) => f.value) as [PlanFormat, ...PlanFormat[]]
export const formatLabel = (type: string) => PLAN_FORMATS.find((f) => f.value === type)?.label ?? type.charAt(0) + type.slice(1).toLowerCase()

/** "Carousel", "static post", "Reels" … → a post type. Unknown text → null. */
export function parseFormat(text: string | null | undefined): PlanFormat | null {
  const t = (text ?? "").trim().toLowerCase()
  if (!t) return null
  if (t.startsWith("carousel")) return "CAROUSEL"
  if (t.startsWith("static") || t === "post" || t === "image" || t === "photo" || t === "single image") return "PHOTO"
  if (t.startsWith("reel") || t === "video") return "REEL"
  if (t.startsWith("stor")) return "STORY"
  return null
}

export const SOURCE_STATUSES = ["UNVERIFIED", "VERIFIED", "RECHECK"] as const
export type SourceStatus = (typeof SOURCE_STATUSES)[number]
export const SOURCE_STATUS_LABEL: Record<SourceStatus, string> = {
  UNVERIFIED: "Not verified",
  VERIFIED: "Verified",
  RECHECK: "Recheck before posting",
}

/** "Every [BRACKET] replaced with verified data before posting" — finds what is left. */
export const BRACKET = /\[[^\]\n]{1,120}\]/g
export function unresolvedBrackets(...texts: (string | null | undefined)[]): string[] {
  const found = new Set<string>()
  for (const t of texts) for (const m of (t ?? "").matchAll(BRACKET)) found.add(m[0])
  return [...found]
}

/** Links inside free text (the sheet puts title and reference links in one cell). */
export const URL_RE = /https?:\/\/[^\s"'<>,]+/gi
export function splitTitleAndLinks(text: string): { title: string; links: string[] } {
  const links = [...new Set((text.match(URL_RE) ?? []).map((u) => u.replace(/\\(?=[_&=])/g, "").replace(/[).]+$/, "")))]
  const title = text.replace(URL_RE, " ").replace(/\s+/g, " ").trim().replace(/^[.,:;|-]+|[.,:;|-]+$/g, "").trim()
  return { title, links }
}

const text = (max: number) => z.string().trim().max(max)
const optionalText = (max: number) => text(max).nullable().optional()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2027-01-14")

/** Creating a planned post (from the grid, the table or an idea). */
export const planPostCreateSchema = z
  .object({
    title: text(191).min(1, "Give the post a title"),
    type: z.enum(FORMAT_VALUES),
    date: isoDate.nullable().optional(),
    hook: optionalText(2000),
    visualDirection: optionalText(2000),
    contentOutline: optionalText(8000),
    referenceUrl: optionalText(4000),
    /** Scheduling a parked idea: it becomes this post and leaves the idea list. */
    ideaId: z.string().min(1).max(40).optional(),
  })
  .strict()

/** Inline edits from the plan table. Any subset. */
export const planPostUpdateSchema = z
  .object({
    title: text(191).min(1, "Give the post a title"),
    type: z.enum(FORMAT_VALUES),
    date: isoDate.nullable(),
    hook: optionalText(2000),
    visualDirection: optionalText(2000),
    contentOutline: optionalText(8000),
    referenceUrl: optionalText(4000),
    expectedVersion: z.number().int().positive(),
  })
  .partial()
  .strict()

export const ruleCreateSchema = z.object({ title: text(191).min(1, "Name the rule"), detail: optionalText(4000) }).strict()
export const ruleUpdateSchema = z
  .object({ title: text(191).min(1), detail: optionalText(4000), active: z.boolean(), position: z.number().int().min(0).max(10_000) })
  .partial()
  .strict()

export const sourceCreateSchema = z
  .object({
    category: text(80).min(1, "Pick a category"),
    item: text(4000).min(1, "Describe the fact or update"),
    source: optionalText(4000),
    status: z.enum(SOURCE_STATUSES).optional(),
    usedIn: optionalText(1000),
    postIds: z.array(z.string().min(1).max(40)).max(50).optional(),
  })
  .strict()
export const sourceUpdateSchema = sourceCreateSchema.partial().strict()

export const ideaCreateSchema = z
  .object({
    title: text(191).min(1, "Give the idea a title"),
    hook: optionalText(2000),
    outline: optionalText(8000),
    format: z.enum(FORMAT_VALUES).nullable().optional(),
  })
  .strict()
export const ideaUpdateSchema = ideaCreateSchema.partial().strict()

/** A day as the calendar means it (Asia/Kolkata), stored at local noon so no timezone moves it to another day. */
export const dateToScheduled = (iso: string) => new Date(`${iso}T12:00:00+05:30`)
export const scheduledToDate = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : null
