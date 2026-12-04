# Employee performance reports — metric definitions

Source of truth for every figure in **Reports → Team performance** and its exports.
Code: `lib/reports/metrics.ts` (formulas), `lib/reports/attribution.ts` (who gets credit),
`lib/reports/service.ts` (loading). Tests: `npm run test:reports` (formulas) and
`npm run test:reports:api` (end-to-end against the dev seed). Change this file and the
code together.

## What counts as work

| Work type | Source | "Completed" means | Due date | Priority |
|---|---|---|---|---|
| **Task** | `Task` + its `TaskEvent` history | first time it reached **Done** | `dueDate` | `priority` |
| **Post deliverable** | `Post` assigned to a designer | first **design submission** for review | `designDueDate` | not recorded |

Cancelled items (task `CANCELLED`, post `CANCELLED`) are kept for visibility but never
count towards completion, on-time or overdue figures.

## Attribution (who gets credit)

* Each person is credited for the time they **held** an item (from `ASSIGNED` to
  `UNASSIGNED` events).
* A completion is credited to whoever held the item **when it was first completed**.
* Someone an item was taken from before completion is **not charged** with it
  ("Reassigned" in their records; excluded from their completion and overdue figures).
* With several assignees at completion, **each** is credited (rows marked *shared*).
  Company totals count every item **once**.
* **Before history existed** (tasks created before `task_events` was introduced) an item
  is attributed to its current assignees from its creation time, flagged *assigned date
  is creation date*. Post reassignment is not recorded, so posts use their current
  designers. Both limits are shown in the report's data notes.

## Periods and time

* Boundaries use the agency timezone (IST; `REPORT_TZ_OFFSET_MINUTES`). "This month" is
  local midnight on the 1st to local midnight on the 1st of the next month.
* The **cutoff** is the end of the period, or *now* while the period is still running.
  Snapshot figures (open, overdue, workload) are "as of the cutoff".
* A due date at local midnight means **by the end of that day**; a due date with a time is
  exact.
* The **previous period** is the period of the same kind immediately before (last month
  for this month; for custom ranges, the same length immediately before).

## Formulas

**Cohort** — items *assigned during the period*. **Throughput** — items *completed during
the period*, whenever they were assigned.

| Metric | Formula | Notes |
|---|---|---|
| Assigned | cohort size | includes cancelled |
| Completion rate | completed (by cutoff) ÷ eligible cohort × 100 | eligible = cohort − cancelled − reassigned away |
| Completed in period | throughput count | an item assigned before the period and finished during it counts here, not in the cohort |
| On-time rate | completed on/before deadline ÷ completions **with a due date** × 100 | completions without a due date are listed separately and are **never** "on time" |
| Late completions / avg days late | completions after their deadline; mean lateness in days | a late completion stays late forever, even after it is "Done" |
| Open | held, not cancelled, not completed at the cutoff | |
| Overdue | open items whose deadline is before the cutoff | separate from historical late completions |
| Overdue rate | overdue ÷ open × 100 | |
| Avg hours to complete | mean of (completed − started) for completions in the period | uses the recorded start (first move to In progress); otherwise the **assignment time as a labelled proxy**. Elapsed time — **not hours worked**. No time tracking exists. |
| Reopen rate | completions later reopened ÷ completions with history × 100 | tasks with history only; "n/a" otherwise |
| Rework rate | completions sent back (rejected / changes requested) ÷ completions with review history × 100 | post deliverables only; tasks have no review step |
| Due in 7 days | open items due within 7 days of the cutoff | |
| Blocked | open tasks in **Blocked** status | |

Any ratio with a zero denominator is shown as **n/a**, never 0%. Period-over-period change
shows the absolute difference, and a % change only when the previous value is not zero.

## Workload level

Open items at the cutoff, against configurable thresholds (Reports → settings):
**Low** (< low), **Balanced**, **High** (≥ high), **Overloaded** (≥ overloaded).
No items ever assigned → **Insufficient data**. A low workload is a scheduling signal, not
a performance judgement.

## Performance score (internal management indicator)

Weighted mean of the components below, each 0–100. Weights are configurable and must add
up to 100 (defaults shown).

| Component | Value | Default weight |
|---|---|---:|
| Completion | completion rate | 30 |
| On time | on-time rate | 30 |
| First-time quality | 100 − rework rate | 20 |
| High-priority delivery | high/urgent completed ÷ high/urgent held × 100 | 10 |
| Keeping work current | 100 − overdue rate | 10 |

* A component with **no data** is left out and its weight is shared proportionally among
  the rest. Missing data never counts as poor performance; the breakdown shows the weight
  actually applied and the records behind each component.
* **No score** below the minimum sample (default 5 items in the period). The report says
  why.
* Task counts alone never drive the score, so splitting work into many small tasks does
  not raise it.
* The score is not an objective measure of a person's value and does not account for team
  or project dependencies; read it with the underlying records.

## Not measured (no data in the system)

Effort estimates or complexity, time tracking (hours worked), reporting manager, team
structure beyond the `department` field, and post priority. Contribution shares are
therefore **share of completed items**, not share of effort.
