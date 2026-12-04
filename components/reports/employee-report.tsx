"use client"

import Link from "next/link"
import useSWR from "swr"
import { ArrowLeft } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/ui/page-header"
import { LoadError } from "@/components/load-error"
import { HBarChart, StackedColumns } from "./charts"
import { Kpi } from "./kpi"
import { RecordsTable, VIEW_LABELS, type RecordView } from "./records-table"
import { ReportFilters } from "./report-filters"
import { DataNotes, WORKLOAD_VARIANT } from "./performance-dashboard"
import { bucketLabel, duration, fetchJson, num, pct, useReportQuery } from "./report-query"

/* eslint-disable @typescript-eslint/no-explicit-any -- payload shape is lib/reports API output */

type Tab = "overview" | "tasks" | "trends" | "projects" | "workload" | "history"
const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["tasks", "Task performance"],
  ["trends", "Productivity trends"],
  ["projects", "Project contribution"],
  ["workload", "Workload"],
  ["history", "Task history"],
]

export default function EmployeeReport({ userId }: { userId: number }) {
  const { get, set, filterString } = useReportQuery()
  const tab = (TABS.some(([t]) => t === get("tab")) ? get("tab") : "overview") as Tab
  const scoped = `${filterString}&employees=${userId}`
  const { data, error, isLoading, mutate } = useSWR(`/api/reports/performance/employees/${userId}?${filterString}`, fetchJson, { keepPreviousData: true })
  const view = (Object.keys(VIEW_LABELS).includes(get("view")) ? get("view") : "all") as RecordView

  const backQuery = new URLSearchParams(filterString)
  backQuery.delete("employees")

  return (
    <div className="space-y-5">
      {data?.scope !== "own" && (
        <Link href={`/dashboard/performance?${backQuery}`} className="inline-flex min-h-9 items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden="true" /> Team performance
        </Link>
      )}
      <PageHeader
        title={data?.employee?.name ?? (error ? "Employee report" : "Loading…")}
        description={
          data
            ? [data.employee.designation ?? data.employee.role, data.employee.department, data.employee.isActive ? null : "Inactive"].filter(Boolean).join(" · ") || "Employee performance report"
            : "Employee performance report"
        }
      >
        {data && <Badge variant={WORKLOAD_VARIANT[data.workload]}>{data.workload}</Badge>}
      </PageHeader>

      <ReportFilters periodLabel={data?.period?.label} canExport={data?.canExport} showEmployee={false} exportExtra={`employees=${userId}`} />

      <nav role="tablist" aria-label="Report sections" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => set({ tab: key === "overview" ? null : key })}
            className={`min-h-9 shrink-0 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              tab === key ? "border-primary bg-primary text-primary-foreground" : "border-border/70 bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {error && !data ? (
        <LoadError what="this employee's report" error={error} onRetry={() => mutate()} />
      ) : isLoading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : data ? (
        <div className={`space-y-5 ${isLoading ? "opacity-60 transition-opacity" : ""}`} aria-busy={isLoading}>
          <DataNotes notes={data.notes} />
          {tab === "overview" && <Overview data={data} goTo={(v) => set({ tab: "history", view: v })} />}
          {tab === "tasks" && <TaskPerformance data={data} goTo={(v) => set({ tab: "history", view: v })} />}
          {tab === "trends" && <Trends data={data} />}
          {tab === "projects" && <ProjectsTab data={data} />}
          {tab === "workload" && <WorkloadTab data={data} goTo={(v) => set({ tab: "history", view: v })} />}
          {tab === "history" && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                <div>
                  <CardTitle className="text-sm">{VIEW_LABELS[view]}</CardTitle>
                  <CardDescription className="text-xs">Every record behind this person’s figures. Click a task to open it.</CardDescription>
                </div>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Which records">
                  {(["all", "assigned", "completed", "open", "overdue", "late", "onTime", "noDue", "cancelled"] as RecordView[]).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={view === v}
                      onClick={() => set({ view: v === "all" ? null : v })}
                      className={`min-h-8 rounded-md border px-2 text-xs ${view === v ? "border-primary bg-primary/10 text-foreground" : "border-border/70 text-muted-foreground hover:bg-muted"}`}
                    >
                      {VIEW_LABELS[v].replace(" in period", "").replace("Completed without a due date", "No due date")}
                    </button>
                  ))}
                </div>
              </CardHeader>
              <CardContent>
                <RecordsTable key={view} filterString={scoped} view={view} showAssignee={false} />
              </CardContent>
            </Card>
          )}
        </div>
      ) : null}
    </div>
  )
}

function Overview({ data, goTo }: { data: any; goTo: (v: RecordView) => void }) {
  const m = data.metrics, c = data.changes, s = data.score
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Assigned in period" value={m.assigned} hint={`${m.cancelled} cancelled · ${m.reassignedAway} handed over`} onOpen={() => goTo("assigned")} />
        <Kpi label="Completed in period" value={m.completedInPeriod} change={c.completedInPeriod} onOpen={() => goTo("completed")} />
        <Kpi label="Completion rate" value={pct(m.completionRate)} change={{ ...c.completionRate, unit: " pts", pct: null }} hint={`${m.completedOfAssigned} of ${m.eligible} assigned`} onOpen={() => goTo("assigned")} />
        <Kpi label="On-time rate" value={pct(m.onTimeRate)} change={{ ...c.onTimeRate, unit: " pts", pct: null }} hint={`${m.onTime} of ${m.completedWithDue} with a due date`} onOpen={() => goTo("late")} />
        <Kpi label="Overdue now" value={m.overdue} goodWhen="down" change={c.overdue} hint={`of ${m.open} open`} onOpen={() => goTo("overdue")} />
        <Kpi label="Avg time to complete" value={duration(m.avgCompletionHours)} goodWhen="down" hint="Elapsed, not hours worked" />
        <Kpi label="Reopened" value={num(m.reopened)} hint={m.reopenRate === null ? "Tasks with history only" : `${pct(m.reopenRate)} of completions`} />
        <Kpi label="Rework rate" value={pct(m.reworkRate)} goodWhen="down" hint={m.reworkRate === null ? "Post deliverables only" : `${m.rework} sent back`} />
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex flex-wrap items-baseline gap-2 text-sm">
            Performance score
            <span className="text-2xl font-semibold tabular-nums">{s.status === "scored" ? s.score : "—"}</span>
            <span className="text-xs font-normal text-muted-foreground">/ 100 · internal management indicator</span>
          </CardTitle>
          <CardDescription className="text-xs">
            {s.status === "scored"
              ? `Weighted from the components below, based on ${s.sample} items. Components without data are left out and their weight shared among the rest — missing data never counts against anyone.`
              : `No score: ${s.reason} A score from too few items would be misleading.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Component</TableHead>
                <TableHead className="text-right text-xs">Value</TableHead>
                <TableHead className="text-right text-xs">Set weight</TableHead>
                <TableHead className="text-right text-xs">Applied weight</TableHead>
                <TableHead className="text-xs">Based on</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.components.map((comp: any) => (
                <TableRow key={comp.key}>
                  <TableCell className="text-xs font-medium">{comp.label}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{comp.value === null ? <span className="text-muted-foreground">n/a</span> : Math.round(comp.value * 10) / 10}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{comp.weight}%</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{comp.appliedWeight}%</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{comp.basis}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="border-t border-border/60 p-3 text-xs text-muted-foreground">
            Not an objective measure of anyone’s value: it doesn’t see effort, complexity or dependencies on others. Read it with the records in Task history.
          </p>
        </CardContent>
      </Card>
    </>
  )
}

function TaskPerformance({ data, goTo }: { data: any; goTo: (v: RecordView) => void }) {
  const m = data.metrics
  const rows: [string, string, string, RecordView | null][] = [
    ["Assigned in period", num(m.assigned), "Items this person started holding during the period (includes cancelled).", "assigned"],
    ["Eligible", num(m.eligible), "Assigned − cancelled − handed over to someone else.", null],
    ["Completed (of assigned)", num(m.completedOfAssigned), "Eligible items completed by the end of the period.", "assigned"],
    ["Completion rate", pct(m.completionRate), "Completed ÷ eligible.", null],
    ["Completed in period", num(m.completedInPeriod), "All completions during the period, whenever assigned.", "completed"],
    ["On time", num(m.onTime), "Completed by the end of the due day.", "onTime"],
    ["Late", num(m.late), `Completed after the deadline${m.avgDaysLate !== null ? ` · ${m.avgDaysLate} days late on average` : ""}.`, "late"],
    ["No due date", num(m.completedWithoutDue), "Completed without a due date — never counted as on time.", "noDue"],
    ["Avg time to complete", duration(m.avgCompletionHours), m.completionTimeBasis === "started" ? "From recorded start to completion (elapsed)." : "From assignment to completion (elapsed, proxy).", null],
    ["High/urgent completed", num(m.highPriorityCompleted), "High or urgent priority items completed in the period.", null],
    ["Reopened", num(m.reopened), m.reopenRate === null ? "Only tracked for tasks with history." : `${pct(m.reopenRate)} of completions were reopened.`, null],
    ["Rework", num(m.rework), m.reworkRate === null ? "Only recorded for post deliverables." : `${pct(m.reworkRate)} of completions sent back by review.`, null],
    ["Cancelled", num(m.cancelled), "Excluded from rates.", "cancelled"],
  ]
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Task performance — {data.period.label}</CardTitle>
          <CardDescription className="text-xs">How each figure is calculated. Click a count to see its records.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableBody>
              {rows.map(([label, value, how, v]) => (
                <TableRow key={label}>
                  <TableCell className="text-xs font-medium">{label}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {v ? <button type="button" className="underline-offset-2 hover:underline" onClick={() => goTo(v)} aria-label={`${label}: view records`}>{value}</button> : value}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{how}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">By priority</CardTitle>
          <CardDescription className="text-xs">Tasks only — post deliverables have no priority.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead className="text-xs">Priority</TableHead><TableHead className="text-right text-xs">Completed</TableHead><TableHead className="text-right text-xs">Open</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {data.priorities.map((p: any) => (
                <TableRow key={p.priority}>
                  <TableCell className="text-xs">{p.priority.charAt(0) + p.priority.slice(1).toLowerCase()}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.completed}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.open}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

function Trends({ data }: { data: any }) {
  const m = data.metrics, p = data.previous
  const cmp: [string, string, string][] = [
    ["Completed", num(m.completedInPeriod), num(p.completedInPeriod)],
    ["Completion rate", pct(m.completionRate), pct(p.completionRate)],
    ["On-time rate", pct(m.onTimeRate), pct(p.onTimeRate)],
    ["Late completions", num(m.late), num(p.late)],
    ["Overdue at period end", num(m.overdue), num(p.overdue)],
    ["Avg time to complete", duration(m.avgCompletionHours), duration(p.avgCompletionHours)],
  ]
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Completions per {data.period.unit}</CardTitle>
          <CardDescription className="text-xs">Split by deadline outcome. Hover or focus a column for its numbers.</CardDescription>
        </CardHeader>
        <CardContent>
          <StackedColumns
            buckets={data.trend.map((b: any) => ({ bucket: b.bucket, values: [b.onTime, b.late, b.completed - b.onTime - b.late] }))}
            series={[{ label: "On time" }, { label: "Late" }, { label: "No due date" }]}
            formatBucket={bucketLabel}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">This period vs previous</CardTitle>
          <CardDescription className="text-xs">The previous period of the same length.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead className="text-xs">Metric</TableHead><TableHead className="text-right text-xs">This</TableHead><TableHead className="text-right text-xs">Previous</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {cmp.map(([l, a, b]) => (
                <TableRow key={l}>
                  <TableCell className="text-xs">{l}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{a}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums text-muted-foreground">{b}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

function ProjectsTab({ data }: { data: any }) {
  if (!data.projects.length) return <p className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">No project work in this period. Standalone tasks aren’t linked to a project.</p>
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Completed by project</CardTitle>
          <CardDescription className="text-xs">Item counts in the period — not effort, which isn’t recorded.</CardDescription>
        </CardHeader>
        <CardContent>
          <HBarChart rows={data.projects.map((p: any) => ({ key: p.projectId, label: p.projectName, value: p.completed }))} />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Project</TableHead>
                <TableHead className="text-right text-xs">Assigned</TableHead>
                <TableHead className="text-right text-xs">Completed</TableHead>
                <TableHead className="text-right text-xs">Open</TableHead>
                <TableHead className="text-right text-xs">Overdue</TableHead>
                <TableHead className="text-right text-xs">On time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.projects.map((p: any) => (
                <TableRow key={p.projectId}>
                  <TableCell className="text-xs"><span className="font-medium">{p.projectName}</span><span className="block text-muted-foreground">{p.clientName ?? "No client"}</span></TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.assigned}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.completed}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.open}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.overdue}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{pct(p.onTimeRate)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

function WorkloadTab({ data, goTo }: { data: any; goTo: (v: RecordView) => void }) {
  const m = data.metrics, t = data.settings.thresholds
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Open items" value={m.open} onOpen={() => goTo("open")} />
        <Kpi label="In progress" value={m.inProgress} />
        <Kpi label="Overdue" value={m.overdue} hint={m.overdueRate === null ? undefined : `${pct(m.overdueRate)} of open`} onOpen={() => goTo("overdue")} />
        <Kpi label="Due in 7 days" value={m.dueNext7Days} />
        <Kpi label="Blocked" value={m.blocked} />
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">Workload level <Badge variant={WORKLOAD_VARIANT[data.workload]}>{data.workload}</Badge></CardTitle>
          <CardDescription className="text-xs">
            Open items at the end of the period: low &lt; {t.low}, high ≥ {t.high}, overloaded ≥ {t.overloaded}. {m.highPriorityOpen} high/urgent item(s) open. A low workload signals spare capacity — it is not a judgement of performance.
          </CardDescription>
        </CardHeader>
      </Card>
    </>
  )
}
