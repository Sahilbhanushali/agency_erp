import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { projectCompanyName } from "@/lib/client-company"
import { postRows, taskRows } from "./attribution"
import {
  DEFAULT_THRESHOLDS,
  DEFAULT_WEIGHTS,
  change,
  completionTrend,
  computeMetrics,
  cutoffOf,
  distinctItems,
  dueDeadline,
  isCompletedBy,
  isOpenAt,
  isOverdueAt,
  performanceScore,
  workloadLevel,
  type MetricSet,
  type Priority,
  type ScoreWeights,
  type WorkRow,
  type WorkloadThresholds,
} from "./metrics"
import { REPORT_TZ_OFFSET_MINUTES as TZ, type ResolvedPeriod } from "./period"

/**
 * Employee performance reporting: loads tasks and post deliverables once per request,
 * normalises them into WorkRows (attribution.ts) and computes every figure with the
 * tested formulas in metrics.ts. Nothing here estimates or fills missing data; gaps are
 * counted in `dataNotes` and shown to the reader.
 */

export const ITEM_LIMIT = 20_000

export interface ReportFilters {
  employeeIds?: number[]
  projectIds?: string[]
  clientIds?: string[]
  departments?: string[]
  priorities?: Priority[]
  source?: "all" | "task" | "post"
}

export interface Employee {
  id: number
  name: string
  email: string
  avatar: string | null
  isActive: boolean
  designation: string | null
  department: string | null
  joiningDate: Date | null
  role: string | null
}

export interface DataNotes {
  preHistoryTasks: number
  postsWithoutDeliveryTime: number
  truncated: boolean
}

export interface ReportSettingsValue {
  weights: ScoreWeights
  thresholds: WorkloadThresholds
}

export async function getReportSettings(): Promise<ReportSettingsValue> {
  const row = await prisma.reportSettings.findUnique({ where: { id: "default" } })
  return {
    weights: { ...DEFAULT_WEIGHTS, ...((row?.weights as Partial<ScoreWeights>) ?? {}) },
    thresholds: { ...DEFAULT_THRESHOLDS, ...((row?.thresholds as Partial<WorkloadThresholds>) ?? {}) },
  }
}

/** Staff who can hold work: people with a role, excluding client contacts. */
export async function loadEmployees(filters: Pick<ReportFilters, "departments">): Promise<Employee[]> {
  const [users, clientEmails] = await Promise.all([
    prisma.user.findMany({
      where: {
        roleId: { not: null },
        ...(filters.departments?.length ? { department: { in: filters.departments } } : {}),
      },
      select: {
        id: true, name: true, email: true, avatar: true, isActive: true,
        designation: true, department: true, joiningDate: true, role: { select: { name: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.client.findMany({ select: { email: true } }),
  ])
  const clients = new Set(clientEmails.map((c) => c.email.toLowerCase()))
  return users
    .filter((u) => !clients.has(u.email.toLowerCase()))
    .map((u) => ({ ...u, role: u.role?.name ?? null }))
}

const projectScope = (f: ReportFilters): Prisma.ProjectWhereInput | undefined =>
  f.projectIds?.length || f.clientIds?.length
    ? {
        ...(f.projectIds?.length ? { id: { in: f.projectIds } } : {}),
        ...(f.clientIds?.length ? { clientId: { in: f.clientIds } } : {}),
      }
    : undefined

/** All work rows relevant to `period` and its previous period. */
export async function loadWorkRows(period: ResolvedPeriod, f: ReportFilters): Promise<{ rows: WorkRow[]; notes: DataNotes }> {
  const since = period.previous.from
  const until = period.to
  const proj = projectScope(f)
  const notes: DataNotes = { preHistoryTasks: 0, postsWithoutDeliveryTime: 0, truncated: false }

  const [tasks, posts] = await Promise.all([
    f.source === "post"
      ? []
      : prisma.task.findMany({
          // Every condition is its own AND entry: spreading several `OR`s into one object
          // would silently overwrite all but the last.
          where: {
            AND: [
              { createdAt: { lt: until } },
              { OR: [{ completedAt: null }, { completedAt: { gte: since } }] },
              ...(f.priorities?.length ? [{ priority: { in: f.priorities } }] : []),
              ...(proj ? [{ OR: [{ project: proj }, { post: { project: proj } }] }] : []),
              ...(f.employeeIds?.length
                ? [{ OR: [{ assignees: { some: { id: { in: f.employeeIds } } } }, { events: { some: { userId: { in: f.employeeIds } } } }] }]
                : []),
            ],
          },
          select: {
            id: true, title: true, status: true, priority: true, dueDate: true, completedAt: true, createdAt: true,
            projectId: true,
            project: { select: { name: true, client: { select: { name: true, company: true } }, clientCompany: { select: { name: true } } } },
            post: { select: { projectId: true, project: { select: { name: true, client: { select: { name: true, company: true } }, clientCompany: { select: { name: true } } } } } },
            assignees: { select: { id: true } },
            events: { select: { type: true, userId: true, fromValue: true, toValue: true, createdAt: true }, orderBy: { createdAt: "asc" } },
          },
          take: ITEM_LIMIT,
        }),
    f.source === "task" || f.priorities?.length
      ? [] // posts carry no priority, so a priority filter leaves only tasks
      : prisma.post.findMany({
          where: {
            AND: [
              { createdAt: { lt: until } },
              { OR: [{ status: { in: ["DRAFT", "REJECTED", "NEEDS_MINOR_CHANGE"] } }, { updatedAt: { gte: since } }] },
              { OR: [{ assignedToId: { not: null } }, { assignedUsers: { some: {} } }] },
              ...(proj ? [{ project: proj }] : []),
              ...(f.employeeIds?.length
                ? [{ OR: [{ assignedToId: { in: f.employeeIds } }, { assignedUsers: { some: { id: { in: f.employeeIds } } } }] }]
                : []),
            ],
          },
          select: {
            id: true, title: true, status: true, customData: true, designDueDate: true, createdAt: true, projectId: true,
            project: { select: { name: true, client: { select: { name: true, company: true } }, clientCompany: { select: { name: true } } } },
            assignedToId: true,
            assignedUsers: { select: { id: true } },
            assignments: { where: { role: "DESIGNER" }, select: { userId: true, assignedAt: true } },
            statusChanges: {
              where: { action: { in: ["SUBMIT", "REJECT", "REQUEST_CHANGES", "CLIENT_REQUEST_CHANGES"] } },
              select: { action: true, createdAt: true },
            },
            approvalFlows: {
              where: { flowType: "DESIGN" },
              select: { submittedAt: true, history: { select: { toStatus: true } } },
            },
          },
          take: ITEM_LIMIT,
        }),
  ])
  notes.truncated = tasks.length === ITEM_LIMIT || posts.length === ITEM_LIMIT

  const rows: WorkRow[] = []
  for (const t of tasks) {
    const project = t.project ?? t.post?.project ?? null
    if (!t.events.some((e) => e.type === "ASSIGNED" || e.type === "UNASSIGNED")) notes.preHistoryTasks++
    rows.push(
      ...taskRows({
        id: t.id, title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate, completedAt: t.completedAt,
        createdAt: t.createdAt, projectId: t.projectId ?? t.post?.projectId ?? null,
        projectName: project?.name ?? null,
        clientName: project ? projectCompanyName(project) || project.client?.name || null : null,
        assigneeIds: t.assignees.map((a) => a.id),
        events: t.events,
      }),
    )
  }

  const DELIVERED = new Set(["SUBMITTED", "RESUBMITTED", "APPROVED", "C_APPROVED", "REJECTED", "NEEDS_MINOR_CHANGE", "SCHEDULED", "POSTED"])
  for (const p of posts) {
    const submits = [
      ...p.statusChanges.filter((c) => c.action === "SUBMIT").map((c) => c.createdAt),
      ...p.approvalFlows.map((f) => f.submittedAt).filter((d): d is Date => !!d),
    ].sort((a, b) => a.getTime() - b.getTime())
    const firstDeliveredAt = submits[0] ?? null
    if (!firstDeliveredAt && DELIVERED.has(p.status)) {
      // Delivered, but the delivery time was never recorded: excluded rather than guessed.
      notes.postsWithoutDeliveryTime++
      continue
    }
    const reworkCount = p.statusChanges.length
      ? p.statusChanges.filter((c) => c.action !== "SUBMIT").length
      : p.approvalFlows.length
        ? p.approvalFlows.flatMap((f) => f.history).filter((h) => h.toStatus === "REJECTED" || h.toStatus === "NEEDS_MINOR_CHANGE").length
        : null
    const custom = (p.customData ?? {}) as { priority?: string }
    rows.push(
      ...postRows({
        id: p.id, title: p.title, status: p.status, priority: custom.priority ?? null, designDueDate: p.designDueDate,
        createdAt: p.createdAt, projectId: p.projectId, projectName: p.project?.name ?? null,
        clientName: projectCompanyName(p.project) || p.project?.client?.name || null,
        assigneeIds: [...(p.assignedToId ? [p.assignedToId] : []), ...p.assignedUsers.map((u) => u.id)],
        assignedAtByUser: new Map(p.assignments.filter((a) => a.userId).map((a) => [a.userId as number, a.assignedAt])),
        firstDeliveredAt,
        reworkCount,
      }),
    )
  }

  const employeeSet = f.employeeIds?.length ? new Set(f.employeeIds) : null
  return { rows: employeeSet ? rows.filter((r) => employeeSet.has(r.assigneeId)) : rows, notes }
}

// ── Composite reports ──────────────────────────────────────────────────────────────

export interface EmployeeSummary {
  employee: Employee
  metrics: MetricSet
  previous: MetricSet
  score: ReturnType<typeof performanceScore>
  workload: ReturnType<typeof workloadLevel>
  projects: number
}

export function summarise(
  employees: Employee[],
  rows: WorkRow[],
  period: ResolvedPeriod,
  settings: ReportSettingsValue,
  now = new Date(),
): EmployeeSummary[] {
  const byUser = new Map<number, WorkRow[]>()
  for (const r of rows) byUser.set(r.assigneeId, [...(byUser.get(r.assigneeId) ?? []), r])
  return employees.map((employee) => {
    const mine = byUser.get(employee.id) ?? []
    const metrics = computeMetrics(mine, period, now, TZ)
    return {
      employee,
      metrics,
      previous: computeMetrics(mine, period.previous as ResolvedPeriod, now, TZ),
      score: performanceScore(metrics, settings.weights, settings.thresholds.minSample),
      workload: workloadLevel(metrics.open, mine.length, settings.thresholds),
      projects: new Set(mine.filter((r) => r.projectId).map((r) => r.projectId)).size,
    }
  })
}

export function companyOverview(rows: WorkRow[], employees: Employee[], period: ResolvedPeriod, now = new Date()) {
  const items = distinctItems(rows)
  const current = computeMetrics(items, period, now, TZ)
  const previous = computeMetrics(items, period.previous as ResolvedPeriod, now, TZ)
  const cutoff = cutoffOf(period, now)
  const open = items.filter((r) => isOpenAt(r, cutoff))
  const priorities = (["URGENT", "HIGH", "MEDIUM", "LOW"] as const).map((p) => ({
    priority: p,
    assigned: items.filter((r) => r.priority === p && r.assignedAt >= period.from && r.assignedAt < period.to).length,
    completed: items.filter((r) => r.priority === p && !r.cancelled && r.completedAt && r.completedAt >= period.from && r.completedAt < period.to).length,
  }))
  return {
    kpis: {
      totalEmployees: employees.length,
      activeEmployees: employees.filter((e) => e.isActive).length,
      ...current,
      // All open items, by whether work has started (overdue ones included).
      inProgress: open.filter((r) => r.startedAt).length,
      pending: open.filter((r) => !r.startedAt).length,
    },
    changes: {
      completedInPeriod: change(current.completedInPeriod, previous.completedInPeriod),
      completionRate: change(current.completionRate, previous.completionRate),
      onTimeRate: change(current.onTimeRate, previous.onTimeRate),
      overdue: change(current.overdue, previous.overdue),
      avgCompletionHours: change(current.avgCompletionHours, previous.avgCompletionHours),
    },
    trend: completionTrend(items, period, TZ, period.unit),
    status: {
      completed: current.completedInPeriod,
      // A partition (each item in exactly one part): overdue wins over started/not started.
      inProgress: open.filter((r) => r.startedAt && !isOverdueAt(r, cutoff, TZ)).length,
      pending: open.filter((r) => !r.startedAt && !isOverdueAt(r, cutoff, TZ)).length,
      overdue: current.overdue,
      cancelled: items.filter((r) => r.cancelled && r.assignedAt >= period.from && r.assignedAt < period.to).length,
    },
    priorities,
    hasPriorityData: items.some((r) => r.priority),
  }
}

/** Per project, with each employee's share (share = completed items ÷ project's completed items). */
export function projectContribution(rows: WorkRow[], employees: Employee[], period: ResolvedPeriod, now = new Date()) {
  const names = new Map(employees.map((e) => [e.id, e.name]))
  const byProject = new Map<string, WorkRow[]>()
  for (const r of rows) {
    if (!r.projectId) continue
    byProject.set(r.projectId, [...(byProject.get(r.projectId) ?? []), r])
  }
  return [...byProject.entries()]
    .map(([projectId, list]) => {
      const m = computeMetrics(distinctItems(list), period, now, TZ)
      const people = new Map<number, WorkRow[]>()
      for (const r of list) people.set(r.assigneeId, [...(people.get(r.assigneeId) ?? []), r])
      const members = [...people.entries()].map(([userId, mine]) => {
        const pm = computeMetrics(mine, period, now, TZ)
        return {
          userId,
          name: names.get(userId) ?? "Former member",
          assigned: pm.assigned,
          completed: pm.completedInPeriod,
          open: pm.open,
          overdue: pm.overdue,
          share: m.completedInPeriod > 0 ? Math.round((pm.completedInPeriod / m.completedInPeriod) * 1000) / 10 : null,
        }
      })
      return {
        projectId,
        projectName: list[0].projectName ?? "Untitled project",
        clientName: list[0].clientName,
        assigned: m.assigned,
        completed: m.completedInPeriod,
        open: m.open,
        overdue: m.overdue,
        completionRate: m.completionRate,
        onTimeRate: m.onTimeRate,
        members: members.sort((a, b) => b.completed - a.completed),
      }
    })
    .filter((p) => p.assigned + p.completed + p.open > 0)
    .sort((a, b) => b.completed + b.open - (a.completed + a.open))
}

// ── Drill-down records ──────────────────────────────────────────────────────────────

export const ITEM_VIEWS = ["assigned", "completed", "open", "overdue", "late", "onTime", "noDue", "cancelled", "all"] as const
export type ItemView = (typeof ITEM_VIEWS)[number]

export function itemsFor(rows: WorkRow[], view: ItemView, period: ResolvedPeriod, now = new Date()) {
  const cutoff = cutoffOf(period, now)
  const inP = (d: Date | null) => !!d && d >= period.from && d < period.to
  const done = (r: WorkRow) => !r.cancelled && inP(r.completedAt)
  const late = (r: WorkRow) => done(r) && !!r.dueAt && r.completedAt! > dueDeadline(r.dueAt, TZ)
  const pick: Record<ItemView, (r: WorkRow) => boolean> = {
    assigned: (r) => inP(r.assignedAt),
    completed: done,
    open: (r) => isOpenAt(r, cutoff),
    overdue: (r) => isOverdueAt(r, cutoff, TZ),
    late,
    onTime: (r) => done(r) && !!r.dueAt && !late(r),
    noDue: (r) => done(r) && !r.dueAt,
    cancelled: (r) => r.cancelled && inP(r.assignedAt),
    all: (r) => inP(r.assignedAt) || done(r) || isOpenAt(r, cutoff),
  }
  return rows.filter(pick[view]).map((r) => ({
    ...r,
    deadline: deadlineStatus(r, cutoff),
    completionHours:
      r.completedAt && r.completedAt >= (r.startedAt ?? r.assignedAt)
        ? Math.round(((r.completedAt.getTime() - (r.startedAt ?? r.assignedAt).getTime()) / 3_600_000) * 10) / 10
        : null,
    /** Completed work that was later reopened says so, so a "Completed" row is never misleading. */
    reopened: (r.reopenedCount ?? 0) > 0,
    state: r.cancelled ? "Cancelled" : r.reassignedAway ? "Reassigned" : isCompletedBy(r, cutoff) ? "Completed" : r.blocked ? "Blocked" : r.startedAt ? "In progress" : "Pending",
  }))
}

function deadlineStatus(r: WorkRow, cutoff: Date): "On time" | "Late" | "Overdue" | "Due" | "No due date" | "—" {
  if (r.cancelled || r.reassignedAway) return "—"
  if (!r.dueAt) return "No due date"
  const deadline = dueDeadline(r.dueAt, TZ)
  if (r.completedAt && r.completedAt <= cutoff) return r.completedAt <= deadline ? "On time" : "Late"
  return deadline < cutoff ? "Overdue" : "Due"
}

export type ItemRecord = ReturnType<typeof itemsFor>[number]
