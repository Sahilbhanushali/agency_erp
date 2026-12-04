// Run: node --test lib/reports/attribution.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { taskRows, postRows } from "./attribution.ts"

const d = (s) => new Date(s)
const task = (o) => ({
  id: "t1", title: "Task", status: "TODO", priority: "HIGH", dueDate: null, completedAt: null,
  createdAt: d("2026-11-01T10:00:00Z"), projectId: "p", projectName: "P", clientName: "C", assigneeIds: [], events: [], ...o,
})
const ev = (type, at, o = {}) => ({ type, createdAt: d(at), userId: null, fromValue: null, toValue: null, ...o })

test("pre-history task: current assignees from creation time, flagged as proxy", () => {
  const rows = taskRows(task({ assigneeIds: [7], status: "DONE", completedAt: d("2026-11-03T10:00:00Z") }))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].assignedAtIsProxy, true)
  assert.equal(rows[0].completedAt.toISOString(), "2026-11-03T10:00:00.000Z")
  assert.equal(rows[0].reopenedCount, null, "no history → reopening unknown")
})

test("reassigned A → B, B completes: A is not charged, B gets the completion", () => {
  const rows = taskRows(task({
    status: "DONE", assigneeIds: [2], completedAt: d("2026-11-09T10:00:00Z"),
    events: [ev("ASSIGNED", "2026-11-01T10:00:00Z", { userId: 1 }), ev("UNASSIGNED", "2026-11-04T10:00:00Z", { userId: 1 }),
      ev("ASSIGNED", "2026-11-04T10:00:00Z", { userId: 2 }), ev("COMPLETED", "2026-11-09T10:00:00Z")],
  }))
  const a = rows.find((r) => r.assigneeId === 1), b = rows.find((r) => r.assigneeId === 2)
  assert.equal(a.reassignedAway, true)
  assert.equal(a.completedAt, null)
  assert.equal(b.reassignedAway, false)
  assert.equal(b.completedAt.toISOString(), "2026-11-09T10:00:00.000Z")
  assert.equal(b.assignedAt.toISOString(), "2026-11-04T10:00:00.000Z")
  assert.equal(b.shared, false)
})

test("completed then reopened: first completion kept, reopen counted, start time from history", () => {
  const rows = taskRows(task({
    status: "IN_PROGRESS", assigneeIds: [1], completedAt: null, // cleared on reopen
    events: [ev("ASSIGNED", "2026-11-01T10:00:00Z", { userId: 1 }), ev("STATUS_CHANGED", "2026-11-02T10:00:00Z", { toValue: "IN_PROGRESS" }),
      ev("COMPLETED", "2026-11-05T10:00:00Z"), ev("REOPENED", "2026-11-06T10:00:00Z", { toValue: "IN_PROGRESS" })],
  }))
  assert.equal(rows[0].completedAt.toISOString(), "2026-11-05T10:00:00.000Z")
  assert.equal(rows[0].reopenedCount, 1)
  assert.equal(rows[0].startedAt.toISOString(), "2026-11-02T10:00:00.000Z")
})

test("two assignees at completion: both credited, marked shared", () => {
  const rows = taskRows(task({
    status: "DONE", assigneeIds: [1, 2], completedAt: d("2026-11-05T10:00:00Z"),
    events: [ev("ASSIGNED", "2026-11-01T10:00:00Z", { userId: 1 }), ev("ASSIGNED", "2026-11-01T10:00:00Z", { userId: 2 }), ev("COMPLETED", "2026-11-05T10:00:00Z")],
  }))
  assert.equal(rows.length, 2)
  assert.ok(rows.every((r) => r.shared && r.completedAt))
})

test("cancelled and blocked flags", () => {
  assert.equal(taskRows(task({ status: "CANCELLED", assigneeIds: [1] }))[0].cancelled, true)
  assert.equal(taskRows(task({ status: "BLOCKED", assigneeIds: [1] }))[0].blocked, true)
})

test("post: delivered = first submission; recorded assignment time preferred over creation", () => {
  const rows = postRows({
    id: "p1", title: "Post", status: "APPROVED", priority: null, designDueDate: d("2026-11-10T00:00:00Z"), createdAt: d("2026-11-01T00:00:00Z"),
    projectId: "pr", projectName: "P", clientName: "C", assigneeIds: [3, 3, 4],
    assignedAtByUser: new Map([[3, d("2026-11-02T00:00:00Z")]]), firstDeliveredAt: d("2026-11-08T00:00:00Z"), reworkCount: 2,
  })
  assert.equal(rows.length, 2, "duplicate assignee ids collapse")
  const r3 = rows.find((r) => r.assigneeId === 3), r4 = rows.find((r) => r.assigneeId === 4)
  assert.equal(r3.assignedAtIsProxy, false)
  assert.equal(r4.assignedAtIsProxy, true)
  assert.equal(r3.itemId, "post:p1")
  assert.equal(r3.reworkCount, 2)
  assert.equal(r3.priority, null)
})
