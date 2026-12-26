import { prisma } from "@/lib/prisma"
import { sendTemplate } from "@/lib/mail/send"
import { recipientsFor } from "@/lib/jobs/service"
import { projectCompanyName } from "@/lib/client-company"

/**
 * The daily project status report (formerly scripts/dailyDelayReport.js).
 *
 * Who gets what — team members are never sent it:
 *   • each project's manager      → the projects they manage
 *   • each project's team lead    → the projects they lead, when the report is turned on
 *                                   for team leads: per project (Project.teamLeadReport),
 *                                   else the default on the scheduled job (options.teamLeads)
 *   • addresses chosen in Settings → Scheduled jobs → every project
 *       "Also send to" (BOTH) adds them; "Only send to" (EXPLICIT) sends to them alone.
 * Deactivated people are skipped, and anyone who turned off report emails in their
 * notification settings is skipped by sendTemplate.
 */

export const PROJECT_STATUS_JOB = "daily-delay-report"

type Status = "BEFORE_TIME" | "ON_TIME" | "DELAY" | "VERY_MUCH_DELAY" | "COMPLETED"
const LABEL: Record<Status, string> = {
  VERY_MUCH_DELAY: "Very much delay",
  DELAY: "Delay",
  ON_TIME: "On time",
  BEFORE_TIME: "Before time",
  COMPLETED: "Completed",
}
const COLOR: Record<Status, string> = {
  VERY_MUCH_DELAY: "#b91c1c",
  DELAY: "#c2410c",
  ON_TIME: "#047857",
  BEFORE_TIME: "#1d4ed8",
  COMPLETED: "#111827",
}

interface Row {
  id: string
  name: string
  company: string
  status: Status
  target: number
  created: number
  design: number
  clientApproved: number
  scheduled: number
  posted: number
}

const DAY = 86_400_000
/** Midnight of the day an instant falls on, in India — the agency's working day. */
const istDay = (d: Date) => Date.parse(`${d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T00:00:00Z`)

/** Same rules as the post page's timing badge: how early the design landed before publish. */
function postTiming(post: { scheduledAt: Date | null; firstDesignAt: Date | null }, now: Date) {
  if (!post.scheduledAt) return null
  const diff = Math.round((istDay(post.scheduledAt) - istDay(post.firstDesignAt ?? now)) / DAY)
  if (post.firstDesignAt) {
    if (diff >= 15) return { status: "BEFORE_TIME" as const, diff }
    if (diff >= 7) return { status: "ON_TIME" as const, diff }
    if (diff >= 2) return { status: "DELAY" as const, diff }
    return { status: "VERY_MUCH_DELAY" as const, diff }
  }
  if (diff >= 7) return null // nothing uploaded yet, but still plenty of time
  if (diff >= 2) return { status: "DELAY" as const, diff }
  return { status: "VERY_MUCH_DELAY" as const, diff }
}

function projectTiming(posts: { status: string; scheduledAt: Date | null; firstDesignAt: Date | null }[], now: Date): Status | null {
  if (posts.length === 0) return null
  if (posts.every((p) => p.status === "POSTED")) return "COMPLETED"
  const timings = posts.filter((p) => p.status !== "POSTED").map((p) => postTiming(p, now)).filter((t) => t !== null)
  if (timings.length === 0) return null
  const avg = Math.round(timings.reduce((s, t) => s + t.diff, 0) / timings.length)
  if (avg >= 15) return "BEFORE_TIME"
  if (avg >= 7) return "ON_TIME"
  if (avg >= 2) return "DELAY"
  return "VERY_MUCH_DELAY"
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

function table(title: string, color: string, rows: Row[], baseUrl: string) {
  const th = (t: string, align = "center") =>
    `<th style="padding:8px;border-bottom:1px solid #e5e7eb;font-size:12px;color:#475569;text-align:${align};font-weight:600;">${t}</th>`
  const td = (v: string | number, align = "center") =>
    `<td style="padding:8px;border-top:1px solid #f1f5f9;font-size:13px;text-align:${align};">${v}</td>`
  const body = rows
    .map(
      (r, i) => `<tr>
        ${td(i + 1)}
        <td style="padding:8px;border-top:1px solid #f1f5f9;font-size:13px;">
          <a href="${baseUrl}/dashboard/projects/${encodeURIComponent(r.id)}" style="color:#1d4ed8;font-weight:600;text-decoration:none;">${escapeHtml(r.name)}</a>
          <div style="font-size:12px;font-weight:600;color:${COLOR[r.status]};">${LABEL[r.status]}</div>
        </td>
        ${td(escapeHtml(r.company), "left")}${td(r.target)}${td(r.created)}${td(r.design)}${td(r.clientApproved)}${td(r.scheduled)}${td(r.posted)}
      </tr>`,
    )
    .join("")
  return `
    <h3 style="margin:24px 0 8px;font-size:15px;color:${color};">${title}</h3>
    <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;">
      <thead><tr style="background:#f8fafc;">${th("#")}${th("Project", "left")}${th("Company", "left")}${th("Target")}${th("Created")}${th("Design")}${th("Client OK")}${th("Scheduled")}${th("Posted")}</tr></thead>
      <tbody>${body}</tbody>
    </table>`
}

function render(rows: Row[], baseUrl: string) {
  const delayed = rows.filter((r) => r.status === "DELAY" || r.status === "VERY_MUCH_DELAY")
  const fine = rows.filter((r) => !delayed.includes(r))
  const count = (s: Status) => rows.filter((r) => r.status === s).length
  const tiles = (Object.keys(LABEL) as Status[])
    .map(
      (s) => `<td style="padding:10px 12px;border:1px solid #e5e7eb;border-radius:8px;">
        <div style="font-size:12px;color:${COLOR[s]};font-weight:600;">${LABEL[s]}</div>
        <div style="font-size:20px;font-weight:700;color:#0f172a;">${count(s)}</div></td>`,
    )
    .join("")
  return `
    <table style="border-collapse:separate;border-spacing:6px;margin:0 -6px;"><tr>${tiles}</tr></table>
    ${delayed.length ? table("Delayed projects", "#b91c1c", delayed, baseUrl) : `<p style="margin:20px 0 0;color:#047857;font-weight:600;">No delayed projects today.</p>`}
    ${fine.length ? table("On time", "#047857", fine, baseUrl) : ""}`
}

const summaryOf = (rows: Row[]) => {
  const delayed = rows.filter((r) => r.status === "DELAY" || r.status === "VERY_MUCH_DELAY").length
  return `${rows.length} project${rows.length === 1 ? "" : "s"} · ${delayed} delayed · ${rows.length - delayed} on time or done`
}

type Reason = "manager" | "team lead" | "chosen"

/**
 * Build and send today's reports. `dryRun` works everything out and says who would get
 * which projects, without sending. `oncePerDay` (the scheduler) does nothing if the
 * report already went out today; a person pressing "Run now" always sends.
 */
export async function sendProjectStatusReports(options: { dryRun?: boolean; oncePerDay?: boolean; now?: Date } = {}) {
  const now = options.now ?? new Date()
  const label = now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
  const todayStart = new Date(istDay(now) - 5.5 * 3600_000)

  if (options.oncePerDay && !options.dryRun) {
    const already = await prisma.auditLog.count({ where: { action: "SEND_DAILY_DELAY_REPORT", createdAt: { gte: todayStart } } })
    if (already > 0) return { date: label, skipped: "already sent today", reports: 0 }
  }

  // This month, in India.
  const ym = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7)
  const monthStart = new Date(`${ym}-01T00:00:00+05:30`)
  const [y, m] = ym.split("-").map(Number)
  const nextMonth = new Date(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00+05:30`)
  const inMonth = { gte: monthStart, lt: nextMonth }

  const [projects, job, choice] = await Promise.all([
    prisma.project.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        postTypes: true,
        teamLeadReport: true,
        client: { select: { company: true } },
        clientCompany: { select: { name: true } },
        manager: { select: { id: true, name: true, email: true, isActive: true } },
        teamLead: { select: { id: true, name: true, email: true, isActive: true } },
        posts: {
          // A post belongs to the month it is scheduled in, or was created in if undated.
          where: { OR: [{ scheduledAt: inMonth }, { scheduledAt: null, createdAt: inMonth }] },
          select: {
            status: true,
            scheduledAt: true,
            assets: { where: { isReference: false }, select: { createdAt: true }, orderBy: { createdAt: "asc" }, take: 1 },
          },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.scheduledJob.findUnique({ where: { key: PROJECT_STATUS_JOB }, select: { options: true } }),
    recipientsFor(PROJECT_STATUS_JOB),
  ])
  const leadsByDefault = (job?.options as { teamLeads?: unknown } | null)?.teamLeads === true

  const rows: Row[] = []
  for (const p of projects) {
    const posts = p.posts.map((x) => ({ status: x.status, scheduledAt: x.scheduledAt, firstDesignAt: x.assets[0]?.createdAt ?? null }))
    const status = projectTiming(posts, now)
    if (!status) continue
    const targets = p.postTypes && typeof p.postTypes === "object" ? Object.values(p.postTypes as Record<string, unknown>) : []
    rows.push({
      id: p.id,
      name: p.name,
      company: projectCompanyName(p) ?? "—",
      status,
      target: targets.reduce<number>((s, n) => s + (Number(n) || 0), 0),
      created: posts.length,
      design: posts.filter((x) => x.firstDesignAt).length,
      clientApproved: posts.filter((x) => x.status === "C_APPROVED").length,
      scheduled: posts.filter((x) => x.status === "SCHEDULED").length,
      posted: posts.filter((x) => x.status === "POSTED").length,
    })
  }
  const rowById = new Map(rows.map((r) => [r.id, r]))

  // email → who they are, why they get it, and which projects
  const inbox = new Map<string, { name: string | null; reasons: Set<Reason>; projects: Set<string> }>()
  const add = (email: string, name: string | null, reason: Reason, ids: string[]) => {
    const key = email.trim().toLowerCase()
    const entry = inbox.get(key) ?? { name, reasons: new Set<Reason>(), projects: new Set<string>() }
    entry.reasons.add(reason)
    for (const id of ids) entry.projects.add(id)
    if (!entry.name && name) entry.name = name
    inbox.set(key, entry)
  }

  const mode = choice?.mode ?? "AUTO"
  if (mode !== "EXPLICIT") {
    for (const p of projects) {
      if (!rowById.has(p.id)) continue
      if (p.manager?.isActive) add(p.manager.email, p.manager.name, "manager", [p.id])
      if (p.teamLead?.isActive && (p.teamLeadReport ?? leadsByDefault)) add(p.teamLead.email, p.teamLead.name, "team lead", [p.id])
    }
  }
  if (mode !== "AUTO" && choice) {
    // A chosen address may be an app user; use their name and skip them if deactivated.
    const users = await prisma.user.findMany({ where: { email: { in: choice.emails } }, select: { email: true, name: true, isActive: true } })
    const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]))
    for (const email of choice.emails) {
      const user = byEmail.get(email.toLowerCase())
      if (user && !user.isActive) continue
      add(email, user?.name ?? null, "chosen", rows.map((r) => r.id))
    }
  }

  const deliveries = [...inbox].map(([to, e]) => ({ to, reasons: [...e.reasons], projects: e.projects.size }))
  if (options.dryRun) return { date: label, dryRun: true, mode, teamLeadsByDefault: leadsByDefault, projects: rows.length, deliveries }
  if (rows.length === 0 || inbox.size === 0) return { date: label, reports: 0, projects: rows.length, skipped: rows.length === 0 ? "no active project has posts this month" : "nobody to send it to" }

  const baseUrl = (process.env.NEXTAUTH_URL ?? process.env.APP_URL ?? "").replace(/\/$/, "")
  let sent = 0, skipped = 0, failed = 0
  for (const [to, entry] of inbox) {
    const mine = rows.filter((r) => entry.projects.has(r.id))
    if (mine.length === 0) continue
    const result = await sendTemplate({
      key: "report.project_status",
      to: [{ email: to, name: entry.name }],
      vars: { dateLabel: label, summary: summaryOf(mine), report: render(mine, baseUrl) },
      entity: { type: "ProjectStatusReport", id: label },
    })
    sent += result.sent
    skipped += result.skipped
    failed += result.failed
  }

  await prisma.auditLog.create({
    data: {
      action: "SEND_DAILY_DELAY_REPORT",
      entityType: "Email",
      newValues: JSON.stringify({ projects: rows.length, recipients: inbox.size, sent, skipped, failed }),
    },
  })
  return { date: label, reports: sent, skipped, failed, projects: rows.length, recipients: inbox.size }
}
