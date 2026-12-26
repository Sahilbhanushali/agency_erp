import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { CATEGORY_IDS, withDefaults, type AlertKind, type NotificationCategory, type NotificationPreferences, type NotificationPreferencesView } from "./preference-rules"

export * from "./preference-rules"

/** Server side of the notification settings: loading them and applying them to queries. */

export async function preferencesFor(userId: number): Promise<NotificationPreferences> {
  const row = await prisma.notificationPreference.findUnique({ where: { userId }, select: { prefs: true } })
  return withDefaults(row?.prefs)
}

/** The settings plus which custom sounds the person has uploaded (metadata only). */
export async function preferencesView(userId: number, prefs?: NotificationPreferences): Promise<NotificationPreferencesView> {
  const [p, sounds] = await Promise.all([
    prefs ?? preferencesFor(userId),
    prisma.notificationSound.findMany({ where: { userId }, select: { kind: true, name: true, size: true, updatedAt: true } }),
  ])
  const customSounds: NotificationPreferencesView["customSounds"] = {}
  for (const s of sounds) {
    customSounds[s.kind as AlertKind] = { name: s.name, size: s.size, version: String(s.updatedAt.getTime()) }
  }
  return { ...p, customSounds }
}

/**
 * Which category an in-app notification belongs to, as a Prisma filter. Notifications
 * carry no category column, so this reads what every creator already writes: the link
 * (tasks, posts, payroll, documents) and, for comments and document checks, the title.
 */
// `link` is nullable, and `NOT (link LIKE …)` is NULL — not TRUE — for a row without a
// link, which would hide it. Pairing each link test with `link IS NOT NULL` makes it FALSE
// instead, so a hidden category never takes unrelated link-less rows with it.
const linkStarts = (prefix: string): Prisma.NotificationWhereInput => ({ AND: [{ link: { not: null } }, { link: { startsWith: prefix } }] })
const linkHas = (part: string): Prisma.NotificationWhereInput => ({ AND: [{ link: { not: null } }, { link: { contains: part } }] })
const comment: Prisma.NotificationWhereInput = { OR: [linkHas("tab=discussion"), { title: { contains: "comment" } }] }
const IN_APP_MATCH: Partial<Record<NotificationCategory, Prisma.NotificationWhereInput>> = {
  tasks: linkStarts("/dashboard/tasks"),
  comments: { AND: [linkStarts("/dashboard/projects/posts"), comment] },
  approvals: { AND: [linkStarts("/dashboard/projects/posts"), { NOT: comment }] },
  hr: { OR: [linkStarts("/dashboard/payroll"), linkStarts("/dashboard/documents"), { title: { startsWith: "Document " } }] },
}

/** The filter that hides the categories this person turned off in the app. */
export function inAppFilter(prefs: NotificationPreferences): Prisma.NotificationWhereInput {
  const hidden = CATEGORY_IDS.filter((id) => !prefs.categories[id].inApp && IN_APP_MATCH[id]).map((id) => IN_APP_MATCH[id]!)
  return hidden.length ? { NOT: { OR: hidden } } : {}
}

/** Email template → category. Templates not listed (sign-in, invites, client links) always send. */
const EMAIL_CATEGORY: Record<string, NotificationCategory> = {
  "task.assigned": "tasks",
  "task.status_changed": "tasks",
  "task.overdue": "tasks",
  "post.submitted": "approvals",
  "post.approved": "approvals",
  "post.changes_requested": "approvals",
  "post.rejected": "approvals",
  "post.client_approved": "approvals",
  "post.client_changes_requested": "approvals",
  "post.scheduled": "approvals",
  "post.published": "approvals",
  "post.assigned": "approvals",
  "project.assigned": "approvals",
  "post.comment": "comments",
  "payroll.payslip": "hr",
  "report.eod": "reports",
  "report.project_status": "reports",
}

/** Lower-cased addresses of staff who turned this template's email off. */
export async function emailOptOuts(templateKey: string, emails: string[]): Promise<Set<string>> {
  const category = EMAIL_CATEGORY[templateKey]
  if (!category || emails.length === 0) return new Set()
  const rows = await prisma.notificationPreference.findMany({
    where: { user: { email: { in: emails } } },
    select: { prefs: true, user: { select: { email: true } } },
  })
  return new Set(
    rows.filter((r) => !withDefaults(r.prefs).categories[category].email).map((r) => r.user.email.toLowerCase()),
  )
}
