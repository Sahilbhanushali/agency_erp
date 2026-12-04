"use client"

import { Fragment, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import useSWR from "swr"
import { AlertTriangle, ChevronDown, ChevronRight, Info } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/ui/page-header"
import { LoadError } from "@/components/load-error"
import { HBarChart, SegmentedBar, StackedColumns } from "./charts"
import { Kpi } from "./kpi"
import { RecordsDialog, type RecordView } from "./records-table"
import { ReportFilters, type FilterOptions } from "./report-filters"
import { ReportSettingsDialog } from "./settings-dialog"
import { bucketLabel, duration, fetchJson, num, pct, useReportQuery } from "./report-query"

/* eslint-disable @typescript-eslint/no-explicit-any -- report payload shapes come from lib/reports/service */

type Tab = "overview" | "employees" | "projects" | "workload" | "compare"
const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["employees", "Employees"],
  ["projects", "Projects"],
  ["workload", "Workload"],
  ["compare", "Compare"],
]

export const WORKLOAD_VARIANT: Record<string, "success" | "warning" | "destructive" | "neutral" | "info"> = {
  Balanced: "success",
  "High Workload": "warning",
  Overloaded: "destructive",
  "Low Workload": "info",
  "Insufficient Data": "neutral",
}

export function ScoreCell({ score }: { score: any }) {
  if (score.status === "scored") return <span className="tabular-nums" title={`Based on ${score.sample} items`}>{score.score}</span>
  return <span className="text-xs text-muted-foreground" title={score.reason}>Not enough data</span>
}

export function DataNotes({ notes }: { notes: { preHistoryTasks: number; postsWithoutDeliveryTime: number; truncated: boolean } }) {
  if (!notes.preHistoryTasks && !notes.postsWithoutDeliveryTime && !notes.truncated) return null
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-foreground">
      <Info className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div className="space-y-0.5">
        <p className="font-medium">About this data</p>
        {notes.preHistoryTasks > 0 && <p>{notes.preHistoryTasks} task(s) predate task history, so they are credited to their current assignees from their creation date.</p>}
        {notes.postsWithoutDeliveryTime > 0 && <p>{notes.postsWithoutDeliveryTime} delivered post(s) have no recorded delivery time and are left out rather than guessed.</p>}
        {notes.truncated && <p>The period has more than 20,000 items; narrow the filters for complete figures.</p>}
        <p>See the metric definitions in the project docs (docs/reports/metric-definitions.md).</p>
      </div>
    </div>
  )
}

export default function PerformanceDashboard() {
  const router = useRouter()
  const { get, set, filterString } = useReportQuery()
  const tab = (TABS.some(([t]) => t === get("tab")) ? get("tab") : "overview") as Tab
  const { data, error, isLoading, mutate } = useSWR(`/api/reports/performance?${filterString}`, fetchJson, { keepPreviousData: true })
  const [drill, setDrill] = useState<{ view: RecordView; title?: string; extra?: string } | null>(null)
  const open = (view: RecordView, title?: string, extra?: string) => setDrill({ view, title, extra })

  return (
    <div className="space-y-5">
      <PageHeader
        title="Team performance"
        description="How assigned work is completed, on time and in balance — calculated from tasks and post deliverables. Every number opens the records behind it."
      >
        {data?.canConfigure && <ReportSettingsDialog settings={data.settings} onSaved={() => mutate()} />}
      </PageHeader>

      <ReportFilters options={data?.options as FilterOptions | undefined} periodLabel={data?.period?.label} canExport={data?.canExport} />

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
        <LoadError what="the performance report" error={error} onRetry={() => mutate()} />
      ) : isLoading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : data ? (
        <div className={isLoading ? "opacity-60 transition-opacity" : ""} aria-busy={isLoading}>
          <div className="space-y-5">
            <DataNotes notes={data.notes} />
            {tab === "overview" && <Overview data={data} open={open} onEmployee={(id) => router.push(`/dashboard/performance/${id}?${filterString}`)} />}
            {tab === "employees" && <EmployeesTable data={data} filterString={filterString} />}
            {tab === "projects" && <Projects data={data} filterString={filterString} open={open} />}
            {tab === "workload" && <Workload data={data} filterString={filterString} open={open} />}
            {tab === "compare" && <Compare data={data} />}
          </div>
        </div>
      ) : null}

      {drill && (
        <RecordsDialog
          open
          onOpenChange={(o) => !o && setDrill(null)}
          view={drill.view}
          title={drill.title}
          filterString={drill.extra ? `${filterString}&${drill.extra}` : filterString}
        />
      )}
    </div>
  )
}

function Overview({ data, open, onEmployee }: { data: any; open: (v: RecordView, t?: string) => void; onEmployee: (id: string) => void }) {
  const k = data.overview.kpis
  const c = data.overview.changes
  const [metric, setMetric] = useState("completedInPeriod")
  const METRICS: Record<string, { label: string; get: (e: any) => number | null; format: (v: number) => string; max?: number }> = {
    completedInPeriod: { label: "Completed in period", get: (e) => e.metrics.completedInPeriod, format: String },
    completionRate: { label: "Completion rate", get: (e) => e.metrics.completionRate, format: (v) => `${v}%`, max: 100 },
    onTimeRate: { label: "On-time rate", get: (e) => e.metrics.onTimeRate, format: (v) => `${v}%`, max: 100 },
    overdueRate: { label: "Overdue rate", get: (e) => e.metrics.overdueRate, format: (v) => `${v}%`, max: 100 },
    open: { label: "Open workload", get: (e) => e.metrics.open, format: String },
    score: { label: "Performance score", get: (e) => (e.score.status === "scored" ? e.score.score : null), format: String, max: 100 },
  }
  const m = METRICS[metric]
  const compareRows = [...data.employees]
    .filter((e: any) => e.metrics.assigned + e.metrics.completedInPeriod + e.metrics.open > 0)
    .sort((a: any, b: any) => (m.get(b) ?? -1) - (m.get(a) ?? -1))
    .map((e: any) => ({ key: String(e.id), label: e.name, value: m.get(e) }))
  const st = data.overview.status

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        <Kpi label="Employees" value={`${k.activeEmployees} / ${k.totalEmployees}`} hint="Active / total" />
        <Kpi label="Assigned in period" value={k.assigned} hint={`${k.cancelled} cancelled`} onOpen={() => open("assigned")} />
        <Kpi label="Completed in period" value={k.completedInPeriod} change={c.completedInPeriod} onOpen={() => open("completed")} />
        <Kpi label="Completion rate" value={pct(k.completionRate)} change={{ ...c.completionRate, unit: " pts", pct: null }} hint={`${k.completedOfAssigned} of ${k.eligible} assigned`} onOpen={() => open("assigned", "Assigned in period")} />
        <Kpi label="On-time rate" value={pct(k.onTimeRate)} change={{ ...c.onTimeRate, unit: " pts", pct: null }} hint={`${k.late} late · ${k.completedWithoutDue} without a due date`} onOpen={() => open("late", "Completed late")} />
        <Kpi label="Overdue now" value={k.overdue} goodWhen="down" change={c.overdue} hint={`of ${k.open} open`} onOpen={() => open("overdue")} />
        <Kpi label="In progress" value={k.inProgress} hint="Open, work started" onOpen={() => open("open", "Open work")} />
        <Kpi label="Pending (not started)" value={k.pending} hint="Open, not started" onOpen={() => open("open", "Open work")} />
        <Kpi
          label="Avg time to complete"
          value={duration(k.avgCompletionHours)}
          goodWhen="down"
          hint={k.completionTimeBasis === "started" ? "From recorded start" : "From assignment · elapsed, not hours worked"}
        />
        <Kpi label="Rework rate" value={pct(k.reworkRate)} goodWhen="down" hint={k.reworkRate === null ? "Recorded for post deliverables only" : "Sent back for changes"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Completion trend</CardTitle>
            <CardDescription className="text-xs">Items completed per {data.period.unit}, split by deadline outcome.</CardDescription>
          </CardHeader>
          <CardContent>
            <StackedColumns
              buckets={data.overview.trend.map((b: any) => ({ bucket: b.bucket, values: [b.onTime, b.late, b.completed - b.onTime - b.late] }))}
              series={[{ label: "On time" }, { label: "Late" }, { label: "No due date" }]}
              formatBucket={bucketLabel}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Status</CardTitle>
            <CardDescription className="text-xs">Completed in period; open work as of the period end. Click a part for its records.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <SegmentedBar
              parts={[
                { key: "completed", label: "Completed", value: st.completed },
                { key: "inProgress", label: "In progress, on track", value: st.inProgress },
                { key: "pending", label: "Not started, on track", value: st.pending },
                { key: "overdue", label: "Overdue", value: st.overdue },
                { key: "cancelled", label: "Cancelled", value: st.cancelled },
              ]}
              onSelect={(key) => open((key === "inProgress" || key === "pending" ? "open" : key) as RecordView)}
            />
            <div>
              <h3 className="mb-2 text-xs font-semibold text-foreground">By priority</h3>
              {data.overview.hasPriorityData ? (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead className="text-xs">Priority</TableHead><TableHead className="text-right text-xs">Assigned</TableHead><TableHead className="text-right text-xs">Completed</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.overview.priorities.map((p: any) => (
                      <TableRow key={p.priority}>
                        <TableCell className="text-xs">{p.priority.charAt(0) + p.priority.slice(1).toLowerCase()}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{p.assigned}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{p.completed}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-xs text-muted-foreground">No priority data (post deliverables have no priority).</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <div>
            <CardTitle className="text-sm">Employee comparison</CardTitle>
            <CardDescription className="text-xs">Click a person for their full report. Read counts with workload and data in mind.</CardDescription>
          </div>
          <Select value={metric} onValueChange={setMetric}>
            <SelectTrigger aria-label="Compare by" className="h-8 w-[190px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(METRICS).map(([key, v]) => <SelectItem key={key} value={key} className="text-xs">{v.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          <HBarChart rows={compareRows} format={m.format} max={m.max} onSelect={onEmployee} />
        </CardContent>
      </Card>
    </>
  )
}

function EmployeesTable({ data, filterString }: { data: any; filterString: string }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "completedInPeriod", dir: -1 })
  const val = (e: any, key: string) =>
    key === "name" ? e.name.toLowerCase() : key === "score" ? (e.score.status === "scored" ? e.score.score : -1) : key === "workload" ? e.workload : e.metrics[key] ?? -1
  const rows = useMemo(
    () => [...data.employees].sort((a: any, b: any) => (val(a, sort.key) > val(b, sort.key) ? 1 : val(a, sort.key) < val(b, sort.key) ? -1 : 0) * sort.dir),
    [data.employees, sort],
  )
  const head = (key: string, label: string, right = true) => (
    <TableHead className={`whitespace-nowrap text-xs ${right ? "text-right" : ""}`}>
      <button type="button" className="hover:text-foreground" onClick={() => setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : -1 })} aria-label={`Sort by ${label}`}>
        {label}{sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
      </button>
    </TableHead>
  )
  if (!rows.length) return <p className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">No employees match these filters.</p>
  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              {head("name", "Employee", false)}
              {head("assigned", "Assigned")}
              {head("completionRate", "Completion")}
              {head("completedInPeriod", "Completed")}
              {head("onTimeRate", "On time")}
              {head("late", "Late")}
              {head("open", "Open")}
              {head("overdue", "Overdue")}
              {head("reworkRate", "Rework")}
              {head("workload", "Workload", false)}
              {head("score", "Score")}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((e: any) => (
              <TableRow key={e.id}>
                <TableCell className="text-xs">
                  <Link href={`/dashboard/performance/${e.id}?${filterString}`} className="font-medium text-foreground hover:text-primary hover:underline">{e.name}</Link>
                  <span className="block text-xs text-muted-foreground">{[e.designation ?? e.role, e.department].filter(Boolean).join(" · ") || "—"}{e.isActive ? "" : " · inactive"}</span>
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">{e.metrics.assigned}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{pct(e.metrics.completionRate)}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{e.metrics.completedInPeriod}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{pct(e.metrics.onTimeRate)}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{e.metrics.late}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{e.metrics.open}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{e.metrics.overdue}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{pct(e.metrics.reworkRate)}</TableCell>
                <TableCell className="text-xs"><Badge variant={WORKLOAD_VARIANT[e.workload]}>{e.workload}</Badge></TableCell>
                <TableCell className="text-right text-xs"><ScoreCell score={e.score} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="border-t border-border/60 p-3 text-xs text-muted-foreground">
          The score is an internal management indicator built from the components shown on each person’s report — not an objective measure of anyone’s value. People with too few items have no score.
        </p>
      </CardContent>
    </Card>
  )
}

function Projects({ data, filterString, open }: { data: any; filterString: string; open: (v: RecordView, t?: string, extra?: string) => void }) {
  const [expanded, setExpanded] = useState<string | null>(null)
  if (!data.projects.length) return <p className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">No project work in this period.</p>
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Project contribution</CardTitle>
        <CardDescription className="text-xs">Share = a person’s completed items ÷ the project’s completed items in the period (item counts, not effort — effort is not recorded).</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">Project</TableHead>
              <TableHead className="text-right text-xs">Assigned</TableHead>
              <TableHead className="text-right text-xs">Completed</TableHead>
              <TableHead className="text-right text-xs">Open</TableHead>
              <TableHead className="text-right text-xs">Overdue</TableHead>
              <TableHead className="text-right text-xs">Completion</TableHead>
              <TableHead className="text-right text-xs">On time</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.projects.map((p: any) => (
              <Fragment key={p.projectId}>
                <TableRow>
                  <TableCell className="text-xs">
                    <button type="button" onClick={() => setExpanded(expanded === p.projectId ? null : p.projectId)} className="inline-flex items-center gap-1 text-left font-medium hover:text-primary" aria-expanded={expanded === p.projectId}>
                      {expanded === p.projectId ? <ChevronDown className="size-3.5" aria-hidden="true" /> : <ChevronRight className="size-3.5" aria-hidden="true" />}
                      {p.projectName}
                    </button>
                    <span className="block pl-4 text-xs text-muted-foreground">{p.clientName ?? "No client"}</span>
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.assigned}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.completed}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{p.open}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {p.overdue > 0 ? <button type="button" className="text-rose-700 underline-offset-2 hover:underline dark:text-rose-400" onClick={() => open("overdue", `Overdue — ${p.projectName}`, `projects=${p.projectId}`)}>{p.overdue}</button> : 0}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{pct(p.completionRate)}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{pct(p.onTimeRate)}</TableCell>
                </TableRow>
                {expanded === p.projectId &&
                  p.members.map((m: any) => (
                    <TableRow key={`${p.projectId}-${m.userId}`} className="bg-muted/30">
                      <TableCell className="pl-8 text-xs">
                        <Link href={`/dashboard/performance/${m.userId}?${filterString}&projects=${p.projectId}`} className="hover:text-primary hover:underline">{m.name}</Link>
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{m.assigned}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{m.completed}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{m.open}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{m.overdue}</TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground" colSpan={2}>Share {pct(m.share)}</TableCell>
                    </TableRow>
                  ))}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function Workload({ data, filterString, open }: { data: any; filterString: string; open: (v: RecordView, t?: string, extra?: string) => void }) {
  const rows = [...data.employees].sort((a: any, b: any) => b.metrics.open - a.metrics.open)
  const group = (pred: (e: any) => boolean) => rows.filter(pred)
  const flags: [string, string, any[]][] = [
    ["Overloaded", "At or above the overloaded threshold", group((e) => e.workload === "Overloaded")],
    ["Several overdue", "Two or more overdue items", group((e) => e.metrics.overdue >= 2)],
    ["Blocked work", "Has blocked tasks", group((e) => e.metrics.blocked > 0)],
    ["High-priority heavy", "Three or more high/urgent items open", group((e) => e.metrics.highPriorityOpen >= 3)],
    ["Light load", "Below the low threshold — capacity, not a verdict", group((e) => e.workload === "Low Workload")],
  ]
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {flags.map(([title, desc, list]) => (
          <Card key={title}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                {title !== "Light load" && list.length > 0 && <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />}
                {title} <span className="text-muted-foreground">({list.length})</span>
              </CardTitle>
              <CardDescription className="text-xs">{desc}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-xs">
              {list.length === 0 ? <p className="text-muted-foreground">Nobody</p> : list.slice(0, 6).map((e: any) => (
                <Link key={e.id} href={`/dashboard/performance/${e.id}?${filterString}`} className="block truncate hover:text-primary hover:underline">{e.name}</Link>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Open work by person</CardTitle>
          <CardDescription className="text-xs">As of the end of the period. Thresholds: low &lt; {data.settings.thresholds.low}, high ≥ {data.settings.thresholds.high}, overloaded ≥ {data.settings.thresholds.overloaded} open items.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Employee</TableHead>
                <TableHead className="text-xs">Level</TableHead>
                <TableHead className="text-right text-xs">Open</TableHead>
                <TableHead className="text-right text-xs">Overdue</TableHead>
                <TableHead className="text-right text-xs">High/urgent</TableHead>
                <TableHead className="text-right text-xs">Due in 7 days</TableHead>
                <TableHead className="text-right text-xs">Blocked</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((e: any) => (
                <TableRow key={e.id}>
                  <TableCell className="text-xs"><Link href={`/dashboard/performance/${e.id}?${filterString}`} className="font-medium hover:text-primary hover:underline">{e.name}</Link></TableCell>
                  <TableCell className="text-xs"><Badge variant={WORKLOAD_VARIANT[e.workload]}>{e.workload}</Badge></TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    <button type="button" className="hover:underline" onClick={() => open("open", `Open — ${e.name}`, `employees=${e.id}`)}>{e.metrics.open}</button>
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    <button type="button" className="hover:underline" onClick={() => open("overdue", `Overdue — ${e.name}`, `employees=${e.id}`)}>{e.metrics.overdue}</button>
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{e.metrics.highPriorityOpen}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{e.metrics.dueNext7Days}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{e.metrics.blocked}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  )
}

function Compare({ data }: { data: any }) {
  const [ids, setIds] = useState<number[]>(() => data.employees.slice(0, 2).map((e: any) => e.id))
  const chosen = ids.map((id) => data.employees.find((e: any) => e.id === id)).filter(Boolean)
  const ROWS: [string, (e: any) => string][] = [
    ["Assigned in period", (e) => num(e.metrics.assigned)],
    ["Completed in period", (e) => `${e.metrics.completedInPeriod} (prev ${e.previous.completedInPeriod})`],
    ["Completion rate", (e) => `${pct(e.metrics.completionRate)} (prev ${pct(e.previous.completionRate)})`],
    ["On-time rate", (e) => `${pct(e.metrics.onTimeRate)} (prev ${pct(e.previous.onTimeRate)})`],
    ["Overdue rate", (e) => pct(e.metrics.overdueRate)],
    ["Avg time to complete*", (e) => duration(e.metrics.avgCompletionHours)],
    ["Reopened", (e) => num(e.metrics.reopened)],
    ["Rework rate", (e) => pct(e.metrics.reworkRate)],
    ["Open workload", (e) => `${e.metrics.open} · ${e.workload}`],
    ["Projects", (e) => num(e.projects)],
    ["Score", (e) => (e.score.status === "scored" ? String(e.score.score) : "Not enough data")],
  ]
  return (
    <Card>
      <CardHeader className="space-y-3 pb-2">
        <div>
          <CardTitle className="text-sm">Compare employees</CardTitle>
          <CardDescription className="text-xs">Same period and filters for everyone. Differences in workload, projects and available data are shown alongside — counts alone don’t make one person better than another.</CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2, 3].map((slot) => (
            <Select
              key={slot}
              value={ids[slot] ? String(ids[slot]) : "none"}
              onValueChange={(v) => {
                const next = [...ids]
                if (v === "none") next.splice(slot, 1)
                else next[slot] = Number(v)
                setIds([...new Set(next.filter(Boolean))])
              }}
            >
              <SelectTrigger aria-label={`Employee ${slot + 1}`} className="h-8 w-[170px] text-xs"><SelectValue placeholder="Add employee" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none" className="text-xs">— None —</SelectItem>
                {data.employees.map((e: any) => <SelectItem key={e.id} value={String(e.id)} className="text-xs">{e.name}</SelectItem>)}
              </SelectContent>
            </Select>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {chosen.length < 2 ? (
          <p className="p-6 text-center text-xs text-muted-foreground">Choose at least two employees to compare.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Metric</TableHead>
                {chosen.map((e: any) => <TableHead key={e.id} className="text-xs">{e.name}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ROWS.map(([label, f]) => (
                <TableRow key={label}>
                  <TableCell className="text-xs font-medium">{label}</TableCell>
                  {chosen.map((e: any) => <TableCell key={e.id} className="text-xs tabular-nums">{f(e)}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <p className="border-t border-border/60 p-3 text-xs text-muted-foreground">* Elapsed time from assignment (or recorded start) to completion, not hours worked. “prev” is the previous period of the same kind.</p>
      </CardContent>
    </Card>
  )
}

