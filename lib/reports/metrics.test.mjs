// Run: node --test lib/reports/metrics.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  computeMetrics, distinctItems, performanceScore, workloadLevel, change, dueDeadline, completionTrend,
  DEFAULT_WEIGHTS, DEFAULT_THRESHOLDS,
} from "./metrics.ts"

const TZ = 330 // IST
const d = (s) => new Date(s)
const PERIOD = { from: d("2026-11-01T00:00:00+05:30"), to: d("2026-12-01T00:00:00+05:30") }
const NOW = d("2026-12-10T12:00:00+05:30")

let n = 0
const row = (o = {}) => ({
  itemId: o.itemId ?? `t${++n}`, source: "task", title: "x", url: "/", projectId: "p1", projectName: "P", clientName: "C",
  priority: "MEDIUM", assigneeId: 1, shared: false, assignedAt: d("2026-11-05T10:00:00+05:30"), assignedAtIsProxy: false,
  reassignedAway: false, dueAt: null, startedAt: null, completedAt: null, cancelled: false, blocked: false,
  reworkCount: null, reopenedCount: null, ...o,
})

test("completion rate excludes cancelled items from the denominator", () => {
  const m = computeMetrics([row({ completedAt: d("2026-11-10T10:00:00+05:30") }), row(), row({ cancelled: true })], PERIOD, NOW, TZ)
  assert.equal(m.assigned, 3)
  assert.equal(m.eligible, 2)
  assert.equal(m.completionRate, 50)
  assert.equal(m.cancelled, 1)
})

test("on-time rate ignores items with no due date; a no-due completion is never 'on time'", () => {
  const m = computeMetrics([
    row({ dueAt: d("2026-11-10T00:00:00+05:30"), completedAt: d("2026-11-10T18:00:00+05:30") }), // same day → on time
    row({ dueAt: d("2026-11-10T00:00:00+05:30"), completedAt: d("2026-11-12T10:00:00+05:30") }), // late
    row({ completedAt: d("2026-11-15T10:00:00+05:30") }), // no due date
  ], PERIOD, NOW, TZ)
  assert.equal(m.completedWithDue, 2)
  assert.equal(m.onTime, 1)
  assert.equal(m.late, 1)
  assert.equal(m.completedWithoutDue, 1)
  assert.equal(m.onTimeRate, 50)
  assert.ok(m.avgDaysLate > 1 && m.avgDaysLate < 2)
})

test("a due date at local midnight means 'by the end of that day'; a timed due date is exact", () => {
  assert.equal(dueDeadline(d("2026-11-10T00:00:00+05:30"), TZ).toISOString(), d("2026-11-10T23:59:59.999+05:30").toISOString())
  assert.equal(dueDeadline(d("2026-11-10T15:00:00+05:30"), TZ).toISOString(), d("2026-11-10T15:00:00+05:30").toISOString())
})

test("a late completion stays late; open overdue is a separate count", () => {
  const m = computeMetrics([
    row({ dueAt: d("2026-11-03T00:00:00+05:30"), completedAt: d("2026-11-20T10:00:00+05:30") }),
    row({ dueAt: d("2026-11-25T00:00:00+05:30") }), // still open, past due at cutoff (Dec 1)
  ], PERIOD, NOW, TZ)
  assert.equal(m.late, 1)
  assert.equal(m.overdue, 1)
  assert.equal(m.open, 1)
  assert.equal(m.overdueRate, 100)
})

test("assigned before the period, completed during it: counts as throughput, not in the cohort", () => {
  const m = computeMetrics([row({ assignedAt: d("2026-10-20T10:00:00+05:30"), completedAt: d("2026-11-03T10:00:00+05:30") })], PERIOD, NOW, TZ)
  assert.equal(m.assigned, 0)
  assert.equal(m.completionRate, null)
  assert.equal(m.completedInPeriod, 1)
})

test("assigned in the period, completed after the period: in the cohort, not completed at the cutoff", () => {
  const m = computeMetrics([row({ completedAt: d("2026-12-05T10:00:00+05:30") })], PERIOD, NOW, TZ)
  assert.equal(m.eligible, 1)
  assert.equal(m.completedOfAssigned, 0)
  assert.equal(m.completionRate, 0)
  assert.equal(m.completedInPeriod, 0)
  assert.equal(m.open, 1, "open as of the period end")
})

test("reassigned task: the earlier holder is not charged for it; the new holder gets the completion", () => {
  const a = row({ itemId: "r1", assigneeId: 1, reassignedAway: true })
  const b = row({ itemId: "r1", assigneeId: 2, assignedAt: d("2026-11-08T10:00:00+05:30"), completedAt: d("2026-11-12T10:00:00+05:30") })
  const ma = computeMetrics([a], PERIOD, NOW, TZ)
  assert.equal(ma.eligible, 0)
  assert.equal(ma.reassignedAway, 1)
  assert.equal(ma.open, 0, "not overdue/open for someone who no longer holds it")
  const mb = computeMetrics([b], PERIOD, NOW, TZ)
  assert.equal(mb.completionRate, 100)
  assert.equal(distinctItems([a, b]).length, 1, "company totals count the task once")
  assert.equal(distinctItems([a, b])[0].assigneeId, 2)
})

test("multiple assignees: shared credit per person, counted once for the company", () => {
  const rows = [row({ itemId: "s1", assigneeId: 1, shared: true, completedAt: d("2026-11-10T10:00:00+05:30") }), row({ itemId: "s1", assigneeId: 2, shared: true, completedAt: d("2026-11-10T10:00:00+05:30") })]
  assert.equal(computeMetrics(rows.filter((r) => r.assigneeId === 1), PERIOD, NOW, TZ).completedInPeriod, 1)
  assert.equal(computeMetrics(distinctItems(rows), PERIOD, NOW, TZ).completedInPeriod, 1)
})

test("reopen rate only over items with history; untracked is null, not zero", () => {
  const tracked = computeMetrics([row({ completedAt: d("2026-11-10T10:00:00+05:30"), reopenedCount: 1 }), row({ completedAt: d("2026-11-11T10:00:00+05:30"), reopenedCount: 0 })], PERIOD, NOW, TZ)
  assert.equal(tracked.reopened, 1)
  assert.equal(tracked.reopenRate, 50)
  const untracked = computeMetrics([row({ completedAt: d("2026-11-10T10:00:00+05:30") })], PERIOD, NOW, TZ)
  assert.equal(untracked.reopenRate, null)
  assert.equal(untracked.reworkRate, null)
})

test("average completion time uses started-at when recorded, else assigned-at (labelled)", () => {
  const m = computeMetrics([row({ assignedAt: d("2026-11-05T10:00:00+05:30"), completedAt: d("2026-11-06T10:00:00+05:30") })], PERIOD, NOW, TZ)
  assert.equal(m.avgCompletionHours, 24)
  assert.equal(m.completionTimeBasis, "assigned")
  const s = computeMetrics([row({ startedAt: d("2026-11-06T04:00:00+05:30"), completedAt: d("2026-11-06T10:00:00+05:30") })], PERIOD, NOW, TZ)
  assert.equal(s.avgCompletionHours, 6)
  assert.equal(s.completionTimeBasis, "started")
})

test("blocked and workload snapshot", () => {
  const m = computeMetrics([row({ blocked: true, priority: "URGENT", dueAt: d("2026-12-03T00:00:00+05:30") }), row({ priority: "HIGH" })], PERIOD, NOW, TZ)
  assert.equal(m.blocked, 1)
  assert.equal(m.highPriorityOpen, 2)
  assert.equal(m.dueNext7Days, 1)
})

test("score: insufficient data is not a low score; missing components re-weight the rest", () => {
  const few = computeMetrics([row({ completedAt: d("2026-11-10T10:00:00+05:30") })], PERIOD, NOW, TZ)
  const s1 = performanceScore(few, DEFAULT_WEIGHTS, 5)
  assert.equal(s1.status, "insufficient")
  const many = computeMetrics(Array.from({ length: 6 }, () => row({ completedAt: d("2026-11-10T10:00:00+05:30") })), PERIOD, NOW, TZ)
  const s2 = performanceScore(many, DEFAULT_WEIGHTS, 5)
  assert.equal(s2.status, "scored")
  // Only completion is measurable (no due dates, no rework data, no high-priority, no open work).
  assert.equal(s2.score, 100)
  assert.equal(s2.components.find((c) => c.key === "completion").appliedWeight, 100)
  assert.equal(s2.components.find((c) => c.key === "quality").appliedWeight, 0)
})

test("workload levels are thresholds, and zero history is 'insufficient', not 'low'", () => {
  assert.equal(workloadLevel(0, 0, DEFAULT_THRESHOLDS), "Insufficient Data")
  assert.equal(workloadLevel(1, 4, DEFAULT_THRESHOLDS), "Low Workload")
  assert.equal(workloadLevel(5, 9, DEFAULT_THRESHOLDS), "Balanced")
  assert.equal(workloadLevel(12, 20, DEFAULT_THRESHOLDS), "High Workload")
  assert.equal(workloadLevel(16, 20, DEFAULT_THRESHOLDS), "Overloaded")
})

test("period change never divides by zero", () => {
  assert.deepEqual(change(10, 0), { abs: 10, pct: null })
  assert.deepEqual(change(null, 5), { abs: null, pct: null })
  assert.deepEqual(change(15, 10), { abs: 5, pct: 50 })
})

test("trend buckets use agency-local dates", () => {
  const t = completionTrend([row({ completedAt: d("2026-11-10T23:30:00+05:30"), dueAt: d("2026-11-11T00:00:00+05:30") })], PERIOD, TZ, "day")
  assert.equal(t.length, 30)
  assert.deepEqual(t.find((b) => b.bucket === "2026-11-10"), { bucket: "2026-11-10", completed: 1, onTime: 1, late: 0 })
})
