"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import useSWR from "swr"
import useSWRInfinite from "swr/infinite"
import { formatDistanceToNowStrict } from "date-fns"
import {
  ArrowDown, ArrowLeft, ArrowUp, CalendarClock, CalendarDays, ChevronDown, Edit, ExternalLink, FileText, FolderKanban, ImageIcon,
  Link2, Mail, Phone, Plus, Search, Users,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { ProjectReportSettings } from "@/components/projects/project-report-settings"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LoadError } from "@/components/load-error"
import { PaginationBar } from "@/components/pagination-bar"
import TaskForm from "@/components/tasks/task-form"
import TaskDetail from "@/components/tasks/task-detail"
import { MemberStack } from "@/components/dashboard/project-carousel"
import { cn, getMediaUrl } from "@/lib/utils"
import { useBreadcrumbTitle } from "@/lib/route-labels"
import { assetKind } from "@/lib/posts/asset-kind"
import { stageOf, STAGE_LABELS, type WorkflowStatus } from "@/lib/posts/workflow-rules"
import {
  badgeVariant, HEALTH_TONE, PRIORITY_TONE, STAGE_TONE, TASK_STATUS_LABEL, TASK_STATUS_TONE, toneClasses, toneFill,
} from "@/lib/ui/status-tone"
import type { Task } from "@/types/task"
import { plansPosts, PROJECT_TYPE_LABEL, type ProjectType } from "@/lib/projects/types"

/* eslint-disable @typescript-eslint/no-explicit-any -- payloads from the project APIs */

const fetcher = async (url: string) => {
  const res = await fetch(url, { credentials: "include" })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`)
  return body
}

const HEALTH_LABEL: Record<string, string> = { on_track: "On track", due_soon: "Due soon", attention: "Needs attention", inactive: "Inactive" }
const TABS = [
  ["overview", "Overview"],
  ["tasks", "Tasks"],
  ["posts", "Posts"],
  ["team", "Team"],
  ["activity", "Activity"],
  ["files", "Files"],
] as const
type Tab = (typeof TABS)[number][0]

const fmtDate = (d: string | null | undefined, withYear = true) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) }) : "—"
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ")

export default function ProjectDetail({ id }: { id: string }) {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const tab = (TABS.some(([t]) => t === params.get("tab")) ? params.get("tab") : "overview") as Tab
  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params.toString())
    if (t === "overview") next.delete("tab")
    else next.set("tab", t)
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false })
  }
  const { data, error, mutate } = useSWR(`/api/projects/${id}/overview`, fetcher)
  useBreadcrumbTitle(id, data?.project?.name)
  // Set by the header's "New task" button on non-social projects; the Tasks tab opens its form.
  const [newTaskRequested, setNewTaskRequested] = useState(false)

  if (error && !data) {
    return (
      <div className="space-y-4">
        <BackLink />
        <LoadError what="this project" error={error} onRetry={() => mutate()} />
      </div>
    )
  }
  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full rounded-xl" />
        <div className="grid gap-3 md:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }
  const p = data.project
  const social = plansPosts(p.type)
  // A website or logo job has no posts; keep the tab only if some were added anyway.
  const tabs = TABS.filter(([key]) => key !== "posts" || social || data.posts.total > 0)
  return (
    <div className="space-y-5">
      <BackLink />
      <header className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-2xs">
        {/* The project image is usually a logo: shown whole in the tile, never cropped into a banner. */}
        <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-border/70 bg-muted/40 p-1.5 sm:size-16">
              {p.image || p.clientLogo ? (
                // eslint-disable-next-line @next/next/no-img-element -- uploaded project image or client logo
                <img src={getMediaUrl((p.image || p.clientLogo)!)} alt="" className="h-full w-full object-contain" />
              ) : (
                <FolderKanban className="size-7 text-muted-foreground" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{p.name}</h1>
                <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", toneClasses[HEALTH_TONE[data.health]])}>{HEALTH_LABEL[data.health]}</span>
                <Badge variant="outline">{PROJECT_TYPE_LABEL[(p.type ?? "SOCIAL_MEDIA") as ProjectType]}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {p.clientName ?? "No client"} · {fmtDate(p.startDate)} – {p.endDate ? fmtDate(p.endDate) : "no end date"}
                {data.daysLeft !== null && p.isActive && (
                  <span className={cn(data.daysLeft < 0 && "text-destructive")}>
                    {" "}· {data.daysLeft < 0 ? `${-data.daysLeft} days past deadline` : data.daysLeft === 0 ? "due today" : `${data.daysLeft} days left`}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.can.edit && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/dashboard/projects/${id}/edit`}><Edit aria-hidden="true" /> Edit project</Link>
              </Button>
            )}
            {social && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/dashboard/projects/${id}/calendar`}><CalendarDays aria-hidden="true" /> Content calendar</Link>
              </Button>
            )}
            {social ? (
              data.can.createPost && (
                <Button asChild size="sm">
                  <Link href={`/dashboard/projects/posts/new?projectId=${id}`}><Plus aria-hidden="true" /> New post</Link>
                </Button>
              )
            ) : (
              data.can.createTask && (
                <Button size="sm" onClick={() => { setNewTaskRequested(true); setTab("tasks") }}>
                  <Plus aria-hidden="true" /> New task
                </Button>
              )
            )}
          </div>
        </div>
      </header>

      <nav role="tablist" aria-label="Project sections" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "min-h-9 shrink-0 rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              tab === key ? "border-primary bg-primary text-primary-foreground" : "border-border/70 bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {label}
            {key === "tasks" && data.tasks.total + data.tasks.cancelled > 0 && <span className="ml-1.5 tabular-nums opacity-70">{data.tasks.total + data.tasks.cancelled}</span>}
            {key === "posts" && data.posts.total > 0 && <span className="ml-1.5 tabular-nums opacity-70">{data.posts.total}</span>}
            {key === "team" && data.team.length > 0 && <span className="ml-1.5 tabular-nums opacity-70">{data.team.length}</span>}
          </button>
        ))}
      </nav>

      {tab === "overview" && <Overview data={data} go={setTab} />}
      {tab === "tasks" && (
        <TasksTab
          projectId={id}
          canCreate={data.can.createTask}
          onChange={() => mutate()}
          openNew={newTaskRequested}
          onOpenedNew={() => setNewTaskRequested(false)}
        />
      )}
      {tab === "posts" && <PostsTab projectId={id} canCreate={data.can.createPost} />}
      {tab === "team" && (
        <div className="space-y-4">
          <TeamTab team={data.team} canEdit={data.can.edit} projectId={id} />
          <ProjectReportSettings projectId={id} onChanged={() => mutate()} />
        </div>
      )}
      {tab === "activity" && <ActivityTab projectId={id} />}
      {tab === "files" && <FilesTab projectId={id} />}
    </div>
  )
}

function BackLink() {
  return (
    <Link href="/dashboard/projects" className="inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden="true" /> Projects
    </Link>
  )
}

/* ─────────────────────────────── Overview ─────────────────────────────── */

function Description({ text }: { text: string | null }) {
  const [expanded, setExpanded] = useState(false)
  if (!text?.trim()) return <p className="text-sm text-muted-foreground">No description yet. Edit the project to add the brief, goals and deliverables.</p>
  const long = text.length > 420 || text.split("\n").length > 6
  return (
    <div>
      <div className={cn("whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90", long && !expanded && "line-clamp-6")}>{text}</div>
      {long && (
        <button type="button" onClick={() => setExpanded(!expanded)} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" aria-expanded={expanded}>
          {expanded ? "Show less" : "Show full description"}
          <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function Stat({ label, value, tone, onClick }: { label: string; value: number; tone?: keyof typeof toneClasses; onClick?: () => void }) {
  const cls = cn("flex flex-col rounded-lg border px-3 py-2 text-left", tone && value ? toneClasses[tone] : "border-border/60")
  const inner = (
    <>
      <span className="text-xs opacity-90">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
    </>
  )
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>{inner}</button>
  ) : (
    <div className={cls}>{inner}</div>
  )
}

function Overview({ data, go }: { data: any; go: (t: Tab) => void }) {
  const p = data.project, t = data.tasks
  const showPosts = plansPosts(p.type) || data.posts.total > 0
  const stages = data.posts.stages.filter((s: any) => s.stage !== "CANCELLED" && (s.count > 0 || ["DRAFT", "PENDING_APPROVAL", "SCHEDULED", "PUBLISHED"].includes(s.stage)))
  return (
    <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">About this project</CardTitle></CardHeader>
          <CardContent><Description text={p.description} /></CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-baseline justify-between gap-2 text-sm">
              Progress
              <span className="text-2xl font-semibold tabular-nums">{data.progress === null ? "—" : `${data.progress}%`}</span>
            </CardTitle>
            <CardDescription className="text-xs">
              {showPosts ? "Completed tasks plus published posts, out of all tasks and posts (cancelled excluded)." : "Completed tasks out of all tasks (cancelled excluded)."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${data.progress ?? 0}%` }} />
            </div>
            <div>
              <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Tasks · {t.total}</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Stat label="Done" value={t.done} tone="success" onClick={() => go("tasks")} />
                <Stat label="In progress" value={t.inProgress} tone="info" onClick={() => go("tasks")} />
                <Stat label="To do" value={t.todo} onClick={() => go("tasks")} />
                <Stat label="Blocked" value={t.blocked} tone="danger" onClick={() => go("tasks")} />
                <Stat label="Overdue" value={t.overdue} tone="danger" onClick={() => go("tasks")} />
              </div>
            </div>
            {showPosts && <div>
              <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Posts · {data.posts.total}</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {stages.map((s: any) => <Stat key={s.stage} label={s.label} value={s.count} tone={STAGE_TONE[s.stage]} onClick={() => go("posts")} />)}
              </div>
            </div>}
          </CardContent>
        </Card>

        {data.deliverables.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Deliverables</CardTitle>
              <CardDescription className="text-xs">Planned per content type (from the project setup) against posts created and published.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Content type</TableHead>
                    <TableHead className="text-right text-xs">Planned</TableHead>
                    <TableHead className="text-right text-xs">Created</TableHead>
                    <TableHead className="text-right text-xs">Published</TableHead>
                    <TableHead className="w-40 text-xs">Created vs plan</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.deliverables.map((d: any) => {
                    const pct = d.planned ? Math.min(100, Math.round((d.created / d.planned) * 100)) : null
                    return (
                      <TableRow key={d.type}>
                        <TableCell className="text-sm">{titleCase(d.type)}</TableCell>
                        <TableCell className="text-right tabular-nums">{d.planned || "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{d.created}</TableCell>
                        <TableCell className="text-right tabular-nums">{d.published}</TableCell>
                        <TableCell>
                          {pct === null ? (
                            <span className="text-xs text-muted-foreground">Not planned</span>
                          ) : (
                            <span className="flex items-center gap-2">
                              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full", pct >= 100 ? toneFill.success : toneFill.info)} style={{ width: `${pct}%` }} /></span>
                              <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{pct}%</span>
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Details</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-muted-foreground">Client</dt>
              <dd className="min-w-0">
                {p.client ? (
                  <Link href={`/dashboard/clients/${p.client.id}`} className="font-medium hover:underline">{p.clientName}</Link>
                ) : "—"}
                {p.client?.email && <a href={`mailto:${p.client.email}`} className="flex items-center gap-1 truncate text-xs text-muted-foreground hover:text-foreground"><Mail className="size-3" aria-hidden="true" />{p.client.email}</a>}
                {p.client?.phone && <a href={`tel:${p.client.phone}`} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Phone className="size-3" aria-hidden="true" />{p.client.phone}</a>}
              </dd>
              <dt className="text-muted-foreground">Type</dt>
              <dd>{PROJECT_TYPE_LABEL[(p.type ?? "SOCIAL_MEDIA") as ProjectType]}</dd>
              {p.budget && (
                <>
                  <dt className="text-muted-foreground">Agreed price</dt>
                  <dd className="tabular-nums">{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(p.budget))}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Manager</dt>
              <dd>{p.manager?.name ?? <span className="text-muted-foreground">Not set</span>}</dd>
              <dt className="text-muted-foreground">Starts</dt>
              <dd>{fmtDate(p.startDate)}</dd>
              <dt className="text-muted-foreground">Ends</dt>
              <dd>{p.endDate ? fmtDate(p.endDate) : <span className="text-muted-foreground">No end date</span>}</dd>
              <dt className="text-muted-foreground">Status</dt>
              <dd><Badge variant={p.isActive ? "success" : "neutral"}>{p.isActive ? "Active" : "Inactive"}</Badge></dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{fmtDate(p.createdAt)}</dd>
              <dt className="text-muted-foreground">Updated</dt>
              <dd>{formatDistanceToNowStrict(new Date(p.updatedAt), { addSuffix: true })}</dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm">Team</CardTitle>
            <button type="button" onClick={() => go("team")} className="text-xs font-medium text-primary hover:underline">View team</button>
          </CardHeader>
          <CardContent>
            {data.team.length === 0 ? (
              <p className="text-sm text-muted-foreground">No one is assigned yet.</p>
            ) : (
              <ul className="space-y-2">
                {data.team.slice(0, 6).map((m: any) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{m.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{m.projectRole}{m.designation ? ` · ${m.designation}` : ""}</span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{m.openTasks} open{m.overdueTasks ? <span className="text-destructive"> · {m.overdueTasks} late</span> : null}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <ActivityPreview projectId={p.id} onAll={() => go("activity")} />
      </div>
    </div>
  )
}

/* ─────────────────────────────── Tasks ─────────────────────────────── */

function SortHead({ label, k, sort, dir, onSort, className }: { label: string; k: string; sort: string; dir: string; onSort: (k: string) => void; className?: string }) {
  return (
    <TableHead className={cn("whitespace-nowrap text-xs", className)} aria-sort={sort === k ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 hover:text-foreground">
        {label}
        {sort === k && (dir === "asc" ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />)}
      </button>
    </TableHead>
  )
}

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function TasksTab({
  projectId, canCreate, onChange, openNew = false, onOpenedNew,
}: { projectId: string; canCreate: boolean; onChange: () => void; openNew?: boolean; onOpenedNew?: () => void }) {
  const [search, setSearch] = useState("")
  const q = useDebounced(search)
  const [status, setStatus] = useState("ALL")
  const [priority, setPriority] = useState("ALL")
  const [sort, setSort] = useState("dueDate")
  const [dir, setDir] = useState("asc")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [formOpen, setFormOpen] = useState(false)
  useEffect(() => {
    if (openNew && canCreate) {
      setFormOpen(true)
      onOpenedNew?.()
    }
  }, [openNew, canCreate, onOpenedNew])
  const [viewing, setViewing] = useState<Task | null>(null)
  useEffect(() => setPage(1), [q, status, priority, sort, dir, pageSize])
  const qs = new URLSearchParams({ projectId, page: String(page), limit: String(pageSize), sort, dir })
  if (q) qs.set("search", q)
  if (status !== "ALL") qs.set("status", status)
  if (priority !== "ALL") qs.set("priority", priority)
  const { data, error, isLoading, mutate } = useSWR(`/api/tasks?${qs}`, fetcher, { keepPreviousData: true })
  const onSort = (k: string) => (sort === k ? setDir(dir === "asc" ? "desc" : "asc") : (setSort(k), setDir(k === "dueDate" ? "asc" : "desc")))
  // Overdue once the due DAY has passed (lib/tasks/due.ts), not from midnight of it.
  const now = new Date(new Date().toDateString()).getTime()
  return (
    <Card>
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm">Tasks</CardTitle>
            <CardDescription className="text-xs">Tasks on this project and on its posts.</CardDescription>
          </div>
          {canCreate && <Button size="sm" onClick={() => setFormOpen(true)}><Plus aria-hidden="true" /> New task</Button>}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" className="h-9 pl-8" />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Filter by status" className="h-9 w-[140px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Any status</SelectItem>
              {Object.entries(TASK_STATUS_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger aria-label="Filter by priority" className="h-9 w-[140px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Any priority</SelectItem>
              {["URGENT", "HIGH", "MEDIUM", "LOW"].map((k) => <SelectItem key={k} value={k}>{titleCase(k)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 p-0 pb-3">
        {error && !data ? (
          <div className="px-4"><LoadError what="tasks" error={error} onRetry={() => mutate()} /></div>
        ) : !data ? (
          <div className="space-y-2 px-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : data.tasks.length === 0 ? (
          <p className="mx-4 rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {q || status !== "ALL" || priority !== "ALL" ? "No tasks match these filters." : canCreate ? "No tasks yet. Add one to plan the work on this project." : "No tasks yet."}
          </p>
        ) : (
          <div className={cn(isLoading && "opacity-60")}>
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead label="Task" k="title" sort={sort} dir={dir} onSort={onSort} />
                  <TableHead className="text-xs">Assignees</TableHead>
                  <SortHead label="Priority" k="priority" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Status" k="status" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Due" k="dueDate" sort={sort} dir={dir} onSort={onSort} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.tasks.map((t: Task) => {
                  const late = t.dueDate && t.status !== "DONE" && t.status !== "CANCELLED" && new Date(t.dueDate).getTime() < now
                  return (
                    <TableRow key={t.id} className="cursor-pointer" onClick={() => setViewing(t)}>
                      <TableCell className="max-w-[320px]">
                        <button type="button" className="block truncate text-left text-sm font-medium hover:underline" onClick={(e) => (e.stopPropagation(), setViewing(t))}>{t.title}</button>
                        {t.post && (
                          <Link href={`/dashboard/projects/posts/${t.post.id}`} onClick={(e) => e.stopPropagation()} className="inline-flex max-w-full items-center gap-1 truncate text-xs text-muted-foreground hover:text-foreground">
                            <Link2 className="size-3 shrink-0" aria-hidden="true" /> {t.post.title}
                          </Link>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{t.assignees.length ? t.assignees.map((a) => a.name).join(", ") : "Unassigned"}</TableCell>
                      <TableCell><Badge variant={badgeVariant(PRIORITY_TONE[t.priority])}>{titleCase(t.priority)}</Badge></TableCell>
                      <TableCell><Badge variant={badgeVariant(TASK_STATUS_TONE[t.status])}>{TASK_STATUS_LABEL[t.status]}</Badge></TableCell>
                      <TableCell className={cn("whitespace-nowrap text-sm tabular-nums", late && "font-medium text-destructive")}>{t.dueDate ? fmtDate(t.dueDate) : "—"}{late && " · late"}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {data && data.total > 0 && (
          <div className="px-4">
            <PaginationBar
              info={{ page, pageSize, total: data.total, totalPages: Math.max(1, Math.ceil(data.total / pageSize)) }}
              isLoading={isLoading}
              label="tasks"
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        )}
      </CardContent>
      <TaskForm open={formOpen} onOpenChange={setFormOpen} link={{ projectId }} onSaved={() => (mutate(), onChange())} />
      {/* Read-only here; editing happens on the Tasks board, where per-task permissions apply. */}
      <TaskDetail task={viewing} open={!!viewing} onOpenChange={(o) => !o && setViewing(null)} canManage={false} onEdit={() => {}} onDelete={() => {}} />
    </Card>
  )
}

/* ─────────────────────────────── Posts ─────────────────────────────── */

const POST_STATUS_FILTERS: [string, string][] = [
  ["all", "Any stage"],
  ["DRAFT", "Draft"],
  ["SUBMITTED", "Pending approval"],
  ["NEEDS_MINOR_CHANGE", "Changes requested"],
  ["REJECTED", "Rejected"],
  ["APPROVED", "Approved"],
  ["C_APPROVED", "Client approved"],
  ["SCHEDULED", "Scheduled"],
  ["POSTED", "Published"],
  ["CANCELLED", "Cancelled"],
]

function PostsTab({ projectId, canCreate }: { projectId: string; canCreate: boolean }) {
  const [search, setSearch] = useState("")
  const q = useDebounced(search)
  const [status, setStatus] = useState("all")
  const [type, setType] = useState("all")
  const [sort, setSort] = useState("createdAt")
  const [dir, setDir] = useState("desc")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  useEffect(() => setPage(1), [q, status, type, sort, dir, pageSize])
  const qs = new URLSearchParams({ projectId, format: "paginated", page: String(page), limit: String(pageSize), sort, dir })
  if (q) qs.set("search", q)
  if (status !== "all") qs.set("status", status)
  if (type !== "all") qs.set("type", type)
  const { data, error, isLoading, mutate } = useSWR(`/api/posts?${qs}`, fetcher, { keepPreviousData: true })
  const onSort = (k: string) => (sort === k ? setDir(dir === "asc" ? "desc" : "asc") : (setSort(k), setDir(k === "title" ? "asc" : "desc")))
  const posts = data?.data ?? []
  return (
    <Card>
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm">Posts</CardTitle>
            <CardDescription className="text-xs">Content for this project, with its approval stage and publish date.</CardDescription>
          </div>
          {canCreate && (
            <Button asChild size="sm"><Link href={`/dashboard/projects/posts/new?projectId=${projectId}`}><Plus aria-hidden="true" /> New post</Link></Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts" aria-label="Search posts" className="h-9 pl-8" />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Filter by stage" className="h-9 w-[170px]"><SelectValue /></SelectTrigger>
            <SelectContent>{POST_STATUS_FILTERS.map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger aria-label="Filter by content type" className="h-9 w-[140px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any type</SelectItem>
              {["PHOTO", "REEL", "STORY", "CAROUSEL", "BLOG", "PPT", "CUSTOM"].map((k) => <SelectItem key={k} value={k}>{titleCase(k)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 p-0 pb-3">
        {error && !data ? (
          <div className="px-4"><LoadError what="posts" error={error} onRetry={() => mutate()} /></div>
        ) : !data ? (
          <div className="space-y-2 px-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        ) : posts.length === 0 ? (
          <p className="mx-4 rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {q || status !== "all" || type !== "all" ? "No posts match these filters." : canCreate ? "No posts yet. Create the first post for this project." : "No posts yet."}
          </p>
        ) : (
          <div className={cn(isLoading && "opacity-60")}>
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead label="Post" k="title" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Type" k="type" sort={sort} dir={dir} onSort={onSort} />
                  <TableHead className="text-xs">Assigned to</TableHead>
                  <SortHead label="Stage" k="status" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Publish date" k="scheduledAt" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead label="Created" k="createdAt" sort={sort} dir={dir} onSort={onSort} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {posts.map((p: any) => {
                  const stage = stageOf({ status: p.status as WorkflowStatus, requiresClientApproval: !!p.requiresClientApproval })
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="max-w-[300px]">
                        <Link href={`/dashboard/projects/posts/${p.id}`} className="block truncate text-sm font-medium hover:underline">{p.title}</Link>
                        {p.platforms?.length > 0 && <span className="block truncate text-xs text-muted-foreground">{p.platforms.map((x: any) => titleCase(x.platform)).join(", ")}</span>}
                      </TableCell>
                      <TableCell className="text-sm">{titleCase(p.type)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{p.assignedTo?.name ?? "Unassigned"}</TableCell>
                      <TableCell><Badge variant={badgeVariant(STAGE_TONE[stage])}>{STAGE_LABELS[stage]}</Badge></TableCell>
                      <TableCell className="whitespace-nowrap text-sm tabular-nums">
                        {p.scheduledAt ? fmtDate(p.scheduledAt) : <span className="text-muted-foreground">Not set</span>}
                        {p.scheduledAt && <span className="block text-xs text-muted-foreground">{p.status === "SCHEDULED" ? "Scheduled" : p.status === "POSTED" ? "Published" : "Planned"}</span>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fmtDate(p.createdAt)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {data && data.pagination?.total > 0 && (
          <div className="px-4">
            <PaginationBar
              info={{ page, pageSize, total: data.pagination.total, totalPages: Math.max(1, data.pagination.totalPages) }}
              isLoading={isLoading}
              label="posts"
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/* ─────────────────────────────── Team ─────────────────────────────── */

function TeamTab({ team, canEdit, projectId }: { team: any[]; canEdit: boolean; projectId: string }) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm"><Users className="size-4" aria-hidden="true" /> Team</CardTitle>
          <CardDescription className="text-xs">Who is on this project and what they are carrying here.</CardDescription>
        </div>
        {canEdit && <Button asChild variant="outline" size="sm"><Link href={`/dashboard/projects/${projectId}/edit`}>Manage team</Link></Button>}
      </CardHeader>
      <CardContent className="p-0">
        {team.length === 0 ? (
          <p className="mx-4 mb-4 rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No one is assigned. {canEdit ? "Use Manage team to add a manager and members." : ""}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Person</TableHead>
                <TableHead className="text-xs">Responsibility</TableHead>
                <TableHead className="text-right text-xs">Open tasks</TableHead>
                <TableHead className="text-right text-xs">Overdue</TableHead>
                <TableHead className="text-right text-xs">Done</TableHead>
                <TableHead className="text-right text-xs">Posts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {team.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <MemberStack members={[m]} total={1} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{m.name}{!m.isActive && <span className="text-muted-foreground"> (inactive)</span>}</span>
                        <span className="block truncate text-xs text-muted-foreground">{[m.designation, m.department].filter(Boolean).join(" · ") || m.role?.name || ""}</span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell><Badge variant={m.projectRole === "Project manager" ? "info" : m.projectRole === "Team lead" ? "success" : "neutral"}>{m.projectRole}</Badge></TableCell>
                  <TableCell className="text-right tabular-nums">{m.openTasks}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", m.overdueTasks && "font-medium text-destructive")}>{m.overdueTasks}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.doneTasks}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.posts}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

/* ─────────────────────────────── Activity ─────────────────────────────── */

const KIND_TONE: Record<string, keyof typeof toneFill> = { post: "info", task: "success", project: "neutral" }

function ActivityList({ items }: { items: any[] }) {
  return (
    <ol className="relative space-y-3 border-l border-border pl-5">
      {items.map((a) => (
        <li key={a.id} className="relative">
          <span className={cn("absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-4 ring-card", toneFill[KIND_TONE[a.kind] ?? "neutral"])} aria-hidden="true" />
          <p className="text-sm">
            <span className="font-medium">{a.actor}</span> <span className="text-muted-foreground">{a.text}</span>{" "}
            {a.subject && (a.href ? <Link href={a.href} className="font-medium hover:underline">{a.subject}</Link> : <span className="font-medium">{a.subject}</span>)}
          </p>
          {a.detail && <p className="mt-0.5 text-xs text-muted-foreground">{a.detail}</p>}
          <time dateTime={a.at} title={new Date(a.at).toLocaleString()} className="text-xs text-muted-foreground">
            {new Date(a.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
          </time>
        </li>
      ))}
    </ol>
  )
}

function ActivityPreview({ projectId, onAll }: { projectId: string; onAll: () => void }) {
  const { data } = useSWR(`/api/projects/${projectId}/activity?limit=5`, fetcher)
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="text-sm">Latest activity</CardTitle>
        <button type="button" onClick={onAll} className="text-xs font-medium text-primary hover:underline">Full timeline</button>
      </CardHeader>
      <CardContent>
        {!data ? <Skeleton className="h-24 w-full" /> : data.items.length === 0 ? <p className="text-sm text-muted-foreground">Nothing has happened yet.</p> : <ActivityList items={data.items} />}
      </CardContent>
    </Card>
  )
}

function ActivityTab({ projectId }: { projectId: string }) {
  const { data, error, size, setSize, isValidating, mutate } = useSWRInfinite(
    (i, prev: any) => (i === 0 ? `/api/projects/${projectId}/activity?limit=25` : prev?.nextBefore ? `/api/projects/${projectId}/activity?limit=25&before=${encodeURIComponent(prev.nextBefore)}` : null),
    fetcher,
  )
  const items = (data ?? []).flatMap((p: any) => p.items)
  const more = !!data?.[data.length - 1]?.nextBefore
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm">Activity timeline</CardTitle>
        <CardDescription className="text-xs">Approvals, scheduling and publishing of this project’s posts, task progress and project changes — newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        {error && !data ? (
          <LoadError what="the activity" error={error} onRetry={() => mutate()} />
        ) : !data ? (
          <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No activity recorded yet.</p>
        ) : (
          <>
            <ActivityList items={items} />
            {more && (
              <Button variant="outline" size="sm" className="mt-4" onClick={() => setSize(size + 1)} loading={isValidating}>Load older activity</Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

/* ─────────────────────────────── Files ─────────────────────────────── */

function FilesTab({ projectId }: { projectId: string }) {
  const [search, setSearch] = useState("")
  const q = useDebounced(search)
  const [kind, setKind] = useState("all")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(24)
  useEffect(() => setPage(1), [q, kind, pageSize])
  const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize), kind })
  if (q) qs.set("search", q)
  const { data, error, isLoading, mutate } = useSWR(`/api/projects/${projectId}/files?${qs}`, fetcher, { keepPreviousData: true })
  return (
    <Card>
      <CardHeader className="space-y-3 pb-3">
        <div>
          <CardTitle className="text-sm">Files</CardTitle>
          <CardDescription className="text-xs">Designs, references and links attached to this project’s posts.</CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by file or post" aria-label="Search files" className="h-9 pl-8" />
          </div>
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger aria-label="Filter files" className="h-9 w-[150px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All files</SelectItem>
              <SelectItem value="deliverable">Deliverables</SelectItem>
              <SelectItem value="reference">References</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && !data ? (
          <LoadError what="files" error={error} onRetry={() => mutate()} />
        ) : !data ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="aspect-square rounded-lg" />)}</div>
        ) : data.files.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{q || kind !== "all" ? "No files match." : "No files yet. Files uploaded to this project’s posts appear here."}</p>
        ) : (
          <ul className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6", isLoading && "opacity-60")}>
            {data.files.map((f: any) => {
              const k = assetKind(f)
              return (
                <li key={f.id} className="min-w-0 overflow-hidden rounded-lg border border-border/70 bg-card">
                  <a href={k === "drive" || k === "link" ? f.url : getMediaUrl(f.url)} target="_blank" rel="noopener noreferrer" className="block aspect-square bg-muted" aria-label={`Open ${f.filename}`}>
                    {k === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element -- uploaded file thumbnail
                      <img src={getMediaUrl(f.url)} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full place-items-center text-muted-foreground">
                        {k === "drive" || k === "link" ? <ExternalLink className="size-7" aria-hidden="true" /> : k === "video" ? <ImageIcon className="size-7" aria-hidden="true" /> : <FileText className="size-7" aria-hidden="true" />}
                      </span>
                    )}
                  </a>
                  <div className="space-y-0.5 p-2">
                    <p className="truncate text-xs font-medium" title={f.filename}>{f.filename === "drive.google.com" ? "Google Drive link" : f.filename}</p>
                    <Link href={`/dashboard/projects/posts/${f.post.id}`} className="block truncate text-xs text-muted-foreground hover:text-foreground" title={f.post.title}>{f.post.title}</Link>
                    <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      {f.isReference && <span className={cn("rounded border px-1", toneClasses.neutral)}>Reference</span>}
                      <CalendarClock className="size-3" aria-hidden="true" />{fmtDate(f.createdAt, false)}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {data && data.total > 0 && (
          <PaginationBar info={{ page, pageSize, total: data.total, totalPages: data.totalPages }} isLoading={isLoading} label="files" onPageChange={setPage} onPageSizeChange={setPageSize} />
        )}
      </CardContent>
    </Card>
  )
}
