import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { scheduledToDate, unresolvedBrackets } from "./schema"

/** What the planner shows for one post: the plan, where it stands, who has it. */
export const PLAN_POST_SELECT = {
  id: true,
  title: true,
  type: true,
  status: true,
  version: true,
  scheduledAt: true,
  hook: true,
  visualDirection: true,
  contentOutline: true,
  referenceUrl: true,
  caption: true,
  requiresClientApproval: true,
  assignedTo: { select: { id: true, name: true, avatar: true } },
  contentSources: { select: { id: true, status: true } },
} satisfies Prisma.PostSelect
export type PlanPostRow = Prisma.PostGetPayload<{ select: typeof PLAN_POST_SELECT }>

const DAY = 86_400_000
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
/** Monday of the week `iso` is in. */
const weekStart = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  return addDays(iso, -((d.getUTCDay() + 6) % 7))
}

export interface MixCheck {
  total: number
  byType: Record<string, number>
  byWeek: { weekStart: string; count: number }[]
  /** The longest run of days with nothing planned, inside the range's first and last post. */
  longestGap: { from: string; to: string; days: number } | null
  /** Days with more than one post. */
  crowdedDays: { date: string; count: number }[]
  brackets: { postId: string; title: string; date: string | null; items: string[] }[]
  /** Facts used by these posts that are not verified yet. */
  unverifiedSources: number
  duplicateTitles: { title: string; postIds: string[] }[]
}

/** The sheet's "Mix check", computed: format mix, weekly rhythm, gaps, and what is not ready to publish. */
export function mixCheck(posts: PlanPostRow[]): MixCheck {
  const dated = posts.filter((p) => p.scheduledAt).map((p) => ({ ...p, date: scheduledToDate(p.scheduledAt)! }))
  const byType: Record<string, number> = {}
  for (const p of posts) byType[p.type] = (byType[p.type] ?? 0) + 1

  const weeks = new Map<string, number>()
  const days = new Map<string, number>()
  for (const p of dated) {
    weeks.set(weekStart(p.date), (weeks.get(weekStart(p.date)) ?? 0) + 1)
    days.set(p.date, (days.get(p.date) ?? 0) + 1)
  }

  let longestGap: MixCheck["longestGap"] = null
  const sortedDays = [...days.keys()].sort()
  for (let i = 1; i < sortedDays.length; i++) {
    const gap = Math.round((Date.parse(sortedDays[i]) - Date.parse(sortedDays[i - 1])) / DAY) - 1
    if (gap > 0 && (!longestGap || gap > longestGap.days)) {
      longestGap = { from: addDays(sortedDays[i - 1], 1), to: addDays(sortedDays[i], -1), days: gap }
    }
  }

  const titles = new Map<string, string[]>()
  for (const p of posts) {
    const key = p.title.trim().toLowerCase()
    titles.set(key, [...(titles.get(key) ?? []), p.id])
  }

  const unverified = new Set<string>()
  for (const p of posts) for (const s of p.contentSources) if (s.status !== "VERIFIED") unverified.add(s.id)

  return {
    total: posts.length,
    byType,
    byWeek: [...weeks].sort(([a], [b]) => a.localeCompare(b)).map(([weekStart, count]) => ({ weekStart, count })),
    longestGap,
    crowdedDays: [...days].filter(([, n]) => n > 1).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
    brackets: posts
      .map((p) => ({ postId: p.id, title: p.title, date: scheduledToDate(p.scheduledAt), items: unresolvedBrackets(p.title, p.hook, p.contentOutline, p.caption) }))
      .filter((b) => b.items.length > 0),
    unverifiedSources: unverified.size,
    duplicateTitles: [...titles]
      .filter(([, ids]) => ids.length > 1)
      .map(([, ids]) => ({ title: posts.find((p) => p.id === ids[0])!.title, postIds: ids })),
  }
}

/** Posts on the calendar between two days (inclusive), plus a bounded list without a date. */
export async function calendarPosts(projectId: string, from: string, to: string) {
  const start = new Date(`${from}T00:00:00+05:30`)
  const end = new Date(`${to}T23:59:59.999+05:30`)
  const [dated, unscheduled] = await Promise.all([
    prisma.post.findMany({
      where: { projectId, scheduledAt: { gte: start, lte: end } },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
      take: 500,
      select: PLAN_POST_SELECT,
    }),
    prisma.post.findMany({
      where: { projectId, scheduledAt: null, status: { notIn: ["POSTED", "CANCELLED"] } },
      orderBy: { createdAt: "asc" },
      take: 100,
      select: PLAN_POST_SELECT,
    }),
  ])
  return { dated, unscheduled }
}
