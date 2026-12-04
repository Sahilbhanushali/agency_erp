/**
 * Employee performance metrics — pure functions over normalised work items.
 *
 * Import-free so every formula is unit-tested in isolation (lib/reports/metrics.test.mjs).
 * The definitions, and why each rule exists, are in docs/reports/metric-definitions.md;
 * keep the two in step.
 */

export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT"
export type WorkSource = "task" | "post"

/**
 * One piece of work as held by ONE person. A task with two assignees is two rows (each
 * marked `shared`); a task reassigned from A to B is a row for A (reassignedAway) and a
 * row for B. Company totals count distinct `itemId`s, never rows.
 */
export interface WorkRow {
  itemId: string
  source: WorkSource
  title: string
  url: string
  projectId: string | null
  projectName: string | null
  clientName: string | null
  priority: Priority | null
  assigneeId: number
  shared: boolean
  assignedAt: Date
  /** assignedAt is the item's creation time, not a recorded assignment. */
  assignedAtIsProxy: boolean
  /** Left this person before it was completed (reassigned). */
  reassignedAway: boolean
  dueAt: Date | null
  startedAt: Date | null
  /** First completion while this person held it. */
  completedAt: Date | null
  cancelled: boolean
  blocked: boolean
  /** Times sent back for changes/rejected; null when the workflow does not record it. */
  reworkCount: number | null
  /** Times reopened after completion; null when there is no history for this item. */
  reopenedCount: number | null
}

export interface Period {
  from: Date
  to: Date
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Report "as of" moment: the end of the period, or now if the period is still running. */
export const cutoffOf = (period: Period, now: Date) => new Date(Math.min(period.to.getTime(), now.getTime()))

const inPeriod = (d: Date | null, p: Period) => !!d && d >= p.from && d < p.to

/**
 * A due date stored at local midnight means "by the end of that day", so it gets the
 * whole day; a due date with a time is exact. `tzOffsetMinutes` is the agency timezone.
 */
export function dueDeadline(dueAt: Date, tzOffsetMinutes: number): Date {
  const local = new Date(dueAt.getTime() + tzOffsetMinutes * 60_000)
  const midnight = local.getUTCHours() === 0 && local.getUTCMinutes() === 0 && local.getUTCSeconds() === 0
  return midnight ? new Date(dueAt.getTime() + DAY - 1) : dueAt
}

export const isCompletedBy = (r: WorkRow, at: Date) => !!r.completedAt && r.completedAt <= at
export const isOpenAt = (r: WorkRow, at: Date) =>
  !r.cancelled && !r.reassignedAway && r.assignedAt <= at && !isCompletedBy(r, at)
export const isOverdueAt = (r: WorkRow, at: Date, tz: number) =>
  isOpenAt(r, at) && !!r.dueAt && dueDeadline(r.dueAt, tz) < at

const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null)

export interface MetricSet {
  /** Cohort: assigned during the period. */
  assigned: number
  eligible: number
  completedOfAssigned: number
  completionRate: number | null
  cancelled: number
  reassignedAway: number
  /** Throughput: completed during the period (whenever assigned). */
  completedInPeriod: number
  completedWithDue: number
  onTime: number
  late: number
  completedWithoutDue: number
  onTimeRate: number | null
  avgDaysLate: number | null
  /** Snapshot at the cutoff. */
  open: number
  inProgress: number
  overdue: number
  overdueRate: number | null
  blocked: number
  highPriorityOpen: number
  dueNext7Days: number
  /** Hours from assignment (or start, when recorded) to completion — NOT working time. */
  avgCompletionHours: number | null
  completionTimeBasis: "started" | "assigned" | "mixed" | null
  highPriorityCompleted: number
  reopened: number | null
  reopenRate: number | null
  rework: number | null
  reworkRate: number | null
}

export function computeMetrics(rows: WorkRow[], period: Period, now: Date, tz: number): MetricSet {
  const cutoff = cutoffOf(period, now)

  const cohort = rows.filter((r) => inPeriod(r.assignedAt, period))
  const eligible = cohort.filter((r) => !r.cancelled && !r.reassignedAway)
  const completedOfAssigned = eligible.filter((r) => isCompletedBy(r, cutoff)).length

  const done = rows.filter((r) => !r.cancelled && inPeriod(r.completedAt, period))
  const withDue = done.filter((r) => r.dueAt)
  const lateRows = withDue.filter((r) => r.completedAt! > dueDeadline(r.dueAt!, tz))
  const daysLate = lateRows.map((r) => (r.completedAt!.getTime() - dueDeadline(r.dueAt!, tz).getTime()) / DAY)

  const open = rows.filter((r) => isOpenAt(r, cutoff))
  const overdue = open.filter((r) => isOverdueAt(r, cutoff, tz))
  const week = cutoff.getTime() + 7 * DAY

  const timed = done.filter((r) => r.completedAt! >= (r.startedAt ?? r.assignedAt))
  const hours = timed.map((r) => (r.completedAt!.getTime() - (r.startedAt ?? r.assignedAt).getTime()) / HOUR)
  const started = timed.filter((r) => r.startedAt).length

  const reopenTracked = done.filter((r) => r.reopenedCount !== null)
  const reworkTracked = done.filter((r) => r.reworkCount !== null)

  return {
    assigned: cohort.length,
    eligible: eligible.length,
    completedOfAssigned,
    completionRate: pct(completedOfAssigned, eligible.length),
    cancelled: cohort.filter((r) => r.cancelled).length,
    reassignedAway: cohort.filter((r) => r.reassignedAway).length,
    completedInPeriod: done.length,
    completedWithDue: withDue.length,
    onTime: withDue.length - lateRows.length,
    late: lateRows.length,
    completedWithoutDue: done.length - withDue.length,
    onTimeRate: pct(withDue.length - lateRows.length, withDue.length),
    avgDaysLate: daysLate.length ? Math.round((daysLate.reduce((a, b) => a + b, 0) / daysLate.length) * 10) / 10 : null,
    open: open.length,
    inProgress: open.filter((r) => r.startedAt && r.startedAt <= cutoff).length,
    overdue: overdue.length,
    overdueRate: pct(overdue.length, open.length),
    blocked: open.filter((r) => r.blocked).length,
    highPriorityOpen: open.filter((r) => r.priority === "HIGH" || r.priority === "URGENT").length,
    dueNext7Days: open.filter((r) => r.dueAt && r.dueAt.getTime() >= cutoff.getTime() && r.dueAt.getTime() <= week).length,
    avgCompletionHours: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
    completionTimeBasis: !timed.length ? null : started === timed.length ? "started" : started === 0 ? "assigned" : "mixed",
    highPriorityCompleted: done.filter((r) => r.priority === "HIGH" || r.priority === "URGENT").length,
    reopened: reopenTracked.length ? reopenTracked.filter((r) => (r.reopenedCount ?? 0) > 0).length : null,
    reopenRate: reopenTracked.length ? pct(reopenTracked.filter((r) => (r.reopenedCount ?? 0) > 0).length, reopenTracked.length) : null,
    rework: reworkTracked.length ? reworkTracked.filter((r) => (r.reworkCount ?? 0) > 0).length : null,
    reworkRate: reworkTracked.length ? pct(reworkTracked.filter((r) => (r.reworkCount ?? 0) > 0).length, reworkTracked.length) : null,
  }
}

/** Distinct items for company-level totals: a shared or reassigned item counts once. */
export function distinctItems(rows: WorkRow[]): WorkRow[] {
  const byItem = new Map<string, WorkRow>()
  for (const r of rows) {
    const prev = byItem.get(r.itemId)
    // Prefer the row that holds the outcome (the current/completing holder).
    if (!prev || (prev.reassignedAway && !r.reassignedAway)) byItem.set(r.itemId, r)
  }
  return [...byItem.values()]
}

// ── Score ──────────────────────────────────────────────────────────────────────────

export interface ScoreWeights {
  completion: number
  onTime: number
  quality: number
  priority: number
  workload: number
}

export const DEFAULT_WEIGHTS: ScoreWeights = { completion: 30, onTime: 30, quality: 20, priority: 10, workload: 10 }

export interface ScoreComponent {
  key: keyof ScoreWeights
  label: string
  value: number | null
  weight: number
  /** Weight actually applied after redistributing unavailable components. */
  appliedWeight: number
  basis: string
}

export type ScoreResult =
  | { status: "scored"; score: number; components: ScoreComponent[]; sample: number }
  | { status: "insufficient"; reason: string; components: ScoreComponent[]; sample: number }

/**
 * Weighted management indicator (NOT an objective measure of a person's value). Each
 * component is 0–100; components with no data are left out and their weight is
 * redistributed, so missing data never counts as poor performance. Below `minSample`
 * items there is no score at all.
 */
export function performanceScore(m: MetricSet, weights: ScoreWeights, minSample: number): ScoreResult {
  const highAssigned = m.highPriorityCompleted + m.highPriorityOpen
  const components: Omit<ScoreComponent, "appliedWeight">[] = [
    { key: "completion", label: "Completion rate", value: m.completionRate, weight: weights.completion, basis: `${m.completedOfAssigned} of ${m.eligible} assigned in period` },
    { key: "onTime", label: "On-time completion", value: m.onTimeRate, weight: weights.onTime, basis: `${m.onTime} of ${m.completedWithDue} completions with a due date` },
    {
      key: "quality",
      label: "First-time quality",
      value: m.reworkRate === null ? null : Math.round((100 - m.reworkRate) * 10) / 10,
      weight: weights.quality,
      basis: m.reworkRate === null ? "Not recorded for this work" : `${m.rework} of completions needed rework`,
    },
    {
      key: "priority",
      label: "High-priority delivery",
      value: highAssigned > 0 ? pctOrNull(m.highPriorityCompleted, highAssigned) : null,
      weight: weights.priority,
      basis: highAssigned > 0 ? `${m.highPriorityCompleted} of ${highAssigned} high/urgent items done` : "No high-priority work",
    },
    {
      key: "workload",
      label: "Keeping work current",
      value: m.overdueRate === null ? null : Math.round((100 - m.overdueRate) * 10) / 10,
      weight: weights.workload,
      basis: m.overdueRate === null ? "No open work" : `${m.overdue} of ${m.open} open items overdue`,
    },
  ]
  const available = components.filter((c) => c.value !== null && c.weight > 0)
  const total = available.reduce((sum, c) => sum + c.weight, 0)
  const withApplied: ScoreComponent[] = components.map((c) => ({
    ...c,
    appliedWeight: c.value !== null && total > 0 ? Math.round((c.weight / total) * 1000) / 10 : 0,
  }))
  const sample = m.eligible + m.completedInPeriod
  if (sample < minSample) {
    return { status: "insufficient", reason: `Needs at least ${minSample} items in the period (has ${sample}).`, components: withApplied, sample }
  }
  if (total === 0) return { status: "insufficient", reason: "No measurable components.", components: withApplied, sample }
  const score = available.reduce((sum, c) => sum + (c.value as number) * (c.weight / total), 0)
  return { status: "scored", score: Math.round(score * 10) / 10, components: withApplied, sample }
}

function pctOrNull(num: number, den: number) {
  return den > 0 ? Math.round((num / den) * 1000) / 10 : null
}

// ── Workload ──────────────────────────────────────────────────────────────────────

export interface WorkloadThresholds {
  low: number
  high: number
  overloaded: number
  minSample: number
}

export const DEFAULT_THRESHOLDS: WorkloadThresholds = { low: 3, high: 10, overloaded: 15, minSample: 5 }

export type WorkloadLevel = "Low Workload" | "Balanced" | "High Workload" | "Overloaded" | "Insufficient Data"

/** Open-item count against thresholds. A light load is a scheduling fact, not a verdict. */
export function workloadLevel(openItems: number, everAssigned: number, t: WorkloadThresholds): WorkloadLevel {
  if (everAssigned === 0) return "Insufficient Data"
  if (openItems >= t.overloaded) return "Overloaded"
  if (openItems >= t.high) return "High Workload"
  if (openItems < t.low) return "Low Workload"
  return "Balanced"
}

// ── Change between periods ─────────────────────────────────────────────────────────

/** Absolute and % change; % is null when the previous value is 0 or either is missing. */
export function change(current: number | null, previous: number | null) {
  if (current === null || previous === null) return { abs: null, pct: null }
  const abs = Math.round((current - previous) * 10) / 10
  return { abs, pct: previous === 0 ? null : Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10 }
}

/** Completions bucketed by day/week/month (bucket keys are agency-local dates). */
export function completionTrend(rows: WorkRow[], period: Period, tz: number, unit: "day" | "week" | "month") {
  const key = (d: Date) => {
    const local = new Date(d.getTime() + tz * 60_000)
    if (unit === "month") return local.toISOString().slice(0, 7)
    if (unit === "week") {
      const dow = (local.getUTCDay() + 6) % 7 // Monday = 0
      return new Date(local.getTime() - dow * DAY).toISOString().slice(0, 10)
    }
    return local.toISOString().slice(0, 10)
  }
  const buckets = new Map<string, { completed: number; onTime: number; late: number }>()
  for (let t = period.from.getTime(); t < period.to.getTime(); t += DAY) {
    const k = key(new Date(t))
    if (!buckets.has(k)) buckets.set(k, { completed: 0, onTime: 0, late: 0 })
  }
  for (const r of distinctItems(rows)) {
    if (r.cancelled || !inPeriod(r.completedAt, period)) continue
    const b = buckets.get(key(r.completedAt!))
    if (!b) continue
    b.completed++
    if (r.dueAt) r.completedAt! > dueDeadline(r.dueAt, tz) ? b.late++ : b.onTime++
  }
  return [...buckets.entries()].map(([bucket, v]) => ({ bucket, ...v }))
}
