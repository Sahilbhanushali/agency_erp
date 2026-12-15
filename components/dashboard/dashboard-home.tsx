"use client"

import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import useSWR from "swr"
import { formatDistanceToNowStrict } from "date-fns"
import {
  AlertTriangle, ArrowRight, Briefcase, CalendarClock, CheckCircle2, CircleDot, ClipboardList, FolderKanban,
  ListTodo, Send, ShieldCheck, Users,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { LoadError } from "@/components/load-error"
import { HBarChart } from "@/components/reports/charts"
import { cn } from "@/lib/utils"
import {
  badgeVariant, PRIORITY_TONE, STAGE_TONE, TASK_STATUS_LABEL, TASK_STATUS_TONE, toneClasses, toneFill, type Tone,
} from "@/lib/ui/status-tone"
import { deadlineText, HEALTH, MemberStack, ProjectCarousel, type ProjectCard } from "./project-carousel"

/* eslint-disable @typescript-eslint/no-explicit-any -- payload shape is lib/dashboard/overview output */

const fetcher = async (url: string) => {
  const res = await fetch(url, { credentials: "include" })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`)
  return body
}

/** Post workflow stage → the Content Pipeline status filter it corresponds to. */
const STAGE_FILTER: Record<string, string> = {
  DRAFT: "draft", PENDING_APPROVAL: "submitted", CHANGES_REQUESTED: "needs_minor_change", REJECTED: "rejected",
  PENDING_CLIENT: "approved", READY_TO_SCHEDULE: "approved", SCHEDULED: "scheduled", PUBLISHED: "posted",
}

const SCOPE_LABEL: Record<string, string> = {
  company: "Company view",
  team: "Your projects",
  own: "Your work",
  client: "Your projects",
}

export default function DashboardHome({ userName }: { userName: string }) {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const project = params.get("project")
  const { data, error, isLoading, mutate } = useSWR(`/api/dashboard/overview${project ? `?project=${encodeURIComponent(project)}` : ""}`, fetcher, {
    keepPreviousData: true,
  })
  const select = (id: string | null) => {
    const next = new URLSearchParams(params.toString())
    if (id) next.set("project", id)
    else next.delete("project")
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false })
  }

  const hour = new Date().getHours()
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
  const projects: ProjectCard[] = data?.projects ?? []
  const selected: ProjectCard | null = data?.selectedProject ?? null
  // Links carry the project filter along, so a KPI opens exactly the records it counts.
  const pq = project ? `&projectId=${encodeURIComponent(project)}` : ""
  const taskScope = data?.scope === "own" ? "mine" : "all"

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{greeting}, {userName.split(" ")[0]}</h1>
          <p className="text-sm text-muted-foreground">
            {selected ? <>Showing <span className="font-medium text-foreground">{selected.name}</span> only.</> : "Here’s what needs your attention across your work."}
          </p>
        </div>
        {data && <Badge variant="outline" className="font-normal">{SCOPE_LABEL[data.scope]}</Badge>}
      </header>

      {error && !data ? (
        <LoadError what="the dashboard" error={error} onRetry={() => mutate()} />
      ) : !data ? (
        <div className="space-y-4">
          <div className="flex gap-3 overflow-hidden">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-56 w-72 shrink-0 rounded-xl" />)}</div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
        </div>
      ) : (
        <>
          <ProjectCarousel
            projects={projects}
            selected={project}
            onSelect={select}
            totals={{ projects: projects.length, attention: projects.filter((p) => p.health === "attention").length }}
          />
          {error && <LoadError what="this project's figures" error={error} onRetry={() => mutate()} />}

          <div className={cn("space-y-6 transition-opacity", isLoading && "opacity-60")} aria-busy={isLoading}>
            {selected && <SelectedProject p={selected} />}
            {data.business && <Business b={data.business} />}
            {data.tasks && <TaskKpis t={data.tasks} scope={taskScope} pq={pq} own={data.scope === "own"} />}
            {data.posts && <Pipeline posts={data.posts} project={project} />}

            <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
              {data.upcomingTasks && <UpcomingTasks tasks={data.upcomingTasks} href={`/dashboard/tasks?scope=${taskScope}&due=week${pq}`} />}
              {data.upcomingPosts && <UpcomingPosts posts={data.upcomingPosts} />}
              {data.pendingApprovals && <PendingApprovals posts={data.pendingApprovals} />}
              {data.workload && <Workload rows={data.workload} />}
            </div>
            <Activity items={data.activity} />
          </div>
        </>
      )}
    </div>
  )
}

function Kpi({ label, value, hint, href, tone, icon: Icon }: { label: string; value: React.ReactNode; hint?: string; href?: string; tone?: Tone; icon?: typeof ListTodo }) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        {label}
        {Icon && <Icon className={cn("size-4", tone === "danger" ? "text-destructive" : tone === "warning" ? "text-amber-600" : tone === "success" ? "text-emerald-600" : "text-muted-foreground")} aria-hidden="true" />}
      </span>
      <span className={cn("text-2xl font-semibold tabular-nums tracking-tight", tone === "danger" && value !== 0 ? "text-destructive" : "text-foreground")}>{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </>
  )
  const cls = "flex min-w-0 flex-col gap-1 rounded-xl border border-border/70 bg-card p-4 shadow-2xs"
  return href ? (
    <Link href={href} className={cn(cls, "transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>{body}</Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

function SelectedProject({ p }: { p: ProjectCard }) {
  const h = HEALTH[p.health]
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-base font-semibold">{p.name}</h2>
            <span className={cn("rounded-full border px-2 py-0.5 text-xs font-medium", h.className)}>{h.label}</span>
          </div>
          <p className="text-xs text-muted-foreground">{p.clientName ?? "No client"} · Manager: {p.manager?.name ?? "not set"}</p>
        </div>
        <div className="text-xs">
          <span className="block text-muted-foreground">Deadline</span>
          <span className="font-medium">{p.endDate ? new Date(p.endDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Not set"} · {deadlineText(p)}</span>
        </div>
        <div className="text-xs">
          <span className="mb-1 block text-muted-foreground">Team</span>
          <MemberStack members={p.members} total={p.memberCount} />
        </div>
        <Link href={`/dashboard/projects/${p.id}`} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted">
          Open project <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </CardContent>
    </Card>
  )
}

function Business({ b }: { b: any }) {
  return (
    <section aria-label="Agency overview" className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {b.clients !== null && <Kpi label="Clients" value={b.clients} href="/dashboard/clients" icon={Briefcase} />}
      <Kpi label="Active projects" value={b.activeProjects} hint={`${b.inactiveProjects} inactive`} href="/dashboard/projects" icon={FolderKanban} />
      {b.employees !== null && <Kpi label="Active employees" value={b.activeEmployees} hint={`of ${b.employees} accounts`} href="/dashboard/users" icon={Users} />}
    </section>
  )
}

function TaskKpis({ t, scope, pq, own }: { t: any; scope: string; pq: string; own: boolean }) {
  // The dashboard counts finished work from all time, so the board opens the same way.
  const base = `/dashboard/tasks?scope=${scope}${pq}&month=ALL`
  return (
    <section aria-label={own ? "My tasks" : "Tasks"} className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground">{own ? "My tasks" : "Tasks"}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Kpi label={own ? "Assigned to me" : "Total"} value={t.total} hint={t.completionRate === null ? "No tasks yet" : `${t.completionRate}% complete`} href={base} icon={ListTodo} />
        <Kpi label="Completed" value={t.done} href={`${base}&status=DONE`} tone="success" icon={CheckCircle2} />
        <Kpi label="In progress" value={t.inProgress} hint={t.blocked ? `${t.blocked} blocked` : undefined} href={`${base}&status=IN_PROGRESS`} icon={CircleDot} />
        <Kpi label="Not started" value={t.todo} href={`${base}&status=TODO`} icon={ClipboardList} />
        <Kpi label="Overdue" value={t.overdue} tone="danger" href={`${base}&due=overdue`} icon={AlertTriangle} />
        <Kpi label="Due this week" value={t.dueThisWeek} hint={`${t.dueToday} due today`} tone="warning" href={`${base}&due=week`} icon={CalendarClock} />
      </div>
      {t.total > 0 && (
        <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Done ${t.done}, in progress ${t.inProgress}, blocked ${t.blocked}, not started ${t.todo}`}>
          {[
            [t.done, toneFill.success],
            [t.inProgress, toneFill.info],
            [t.blocked, toneFill.danger],
            [t.todo, toneFill.neutral],
          ].map(([v, c], i) => (v ? <span key={i} className={cn("h-full border-r-2 border-card last:border-r-0", c as string)} style={{ width: `${((v as number) / t.total) * 100}%` }} /> : null))}
        </div>
      )}
    </section>
  )
}

function Pipeline({ posts, project }: { posts: any; project: string | null }) {
  const stages = posts.stages.filter((s: any) => s.stage !== "CANCELLED")
  const link = (stage: string) => `/dashboard/projects/posts?status=${STAGE_FILTER[stage]}${project ? `&projectId=${encodeURIComponent(project)}` : ""}`
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm"><Send className="size-4 text-muted-foreground" aria-hidden="true" /> Content pipeline</CardTitle>
        <CardDescription className="text-xs">{posts.total} post{posts.total === 1 ? "" : "s"} by stage. Click a stage to open those posts.</CardDescription>
      </CardHeader>
      <CardContent>
        {posts.total === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">No posts yet. Create posts from a project to plan content.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {stages.map((s: any) => (
              <Link
                key={s.stage}
                href={link(s.stage)}
                className={cn("flex min-h-16 flex-col justify-between rounded-lg border px-3 py-2 transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", s.count ? toneClasses[STAGE_TONE[s.stage]] : "border-border/60 text-muted-foreground")}
              >
                <span className="text-xs leading-tight">{s.label}</span>
                <span className="text-xl font-semibold tabular-nums">{s.count}</span>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">{children}</p>
}

const shortDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" })

function UpcomingTasks({ tasks, href }: { tasks: any[]; href: string }) {
  // Overdue once the due DAY has passed (lib/tasks/due.ts), not from midnight of it.
  const now = new Date(new Date().toDateString()).getTime()
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
        <div>
          <CardTitle className="text-sm">Deadlines</CardTitle>
          <CardDescription className="text-xs">Open tasks overdue or due in the next 14 days.</CardDescription>
        </div>
        <Link href={href} className="text-xs font-medium text-primary hover:underline">All tasks</Link>
      </CardHeader>
      <CardContent>
        {tasks.length === 0 ? (
          <EmptyLine>Nothing due soon. 🎉</EmptyLine>
        ) : (
          <ul className="divide-y divide-border/60">
            {tasks.map((t) => {
              const late = new Date(t.dueDate).getTime() < now
              return (
                <li key={t.id}>
                  <Link href={`/dashboard/tasks?scope=all&task=${t.id}`} className="flex items-center gap-3 rounded-md px-1 py-2 hover:bg-muted/50">
                    <span className={cn("w-14 shrink-0 text-xs font-medium tabular-nums", late ? "text-destructive" : "text-muted-foreground")}>{shortDate(t.dueDate)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">{t.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{t.project?.name ?? "No project"}{t.assignees.length ? ` · ${t.assignees.map((a: any) => a.name).join(", ")}` : " · Unassigned"}</span>
                    </span>
                    <Badge variant={badgeVariant(PRIORITY_TONE[t.priority] ?? "neutral")} className="hidden sm:inline-flex">{t.priority.charAt(0) + t.priority.slice(1).toLowerCase()}</Badge>
                    <Badge variant={badgeVariant(late ? "danger" : TASK_STATUS_TONE[t.status])}>{late ? "Overdue" : TASK_STATUS_LABEL[t.status]}</Badge>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function UpcomingPosts({ posts }: { posts: any[] }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
        <div>
          <CardTitle className="text-sm">Publishing schedule</CardTitle>
          <CardDescription className="text-xs">Next posts by planned or scheduled publish date.</CardDescription>
        </div>
        <Link href="/dashboard/calendar" className="text-xs font-medium text-primary hover:underline">Calendar</Link>
      </CardHeader>
      <CardContent>
        {posts.length === 0 ? (
          <EmptyLine>No upcoming posts. Give a post a planned publish date to see it here.</EmptyLine>
        ) : (
          <ul className="divide-y divide-border/60">
            {posts.map((p) => (
              <li key={p.id}>
                <Link href={`/dashboard/projects/posts/${p.id}`} className="flex items-center gap-3 rounded-md px-1 py-2 hover:bg-muted/50">
                  <span className="w-14 shrink-0 text-xs font-medium tabular-nums text-muted-foreground">{shortDate(p.scheduledAt)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">{p.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {p.project?.name} · {p.type.charAt(0) + p.type.slice(1).toLowerCase()}
                      {p.platforms.length ? ` · ${p.platforms.map((x: any) => x.platform.charAt(0) + x.platform.slice(1).toLowerCase()).join(", ")}` : ""}
                    </span>
                  </span>
                  <Badge variant={badgeVariant(STAGE_TONE[p.stage])}>{p.stage === "SCHEDULED" ? "Scheduled" : "Planned"}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function PendingApprovals({ posts }: { posts: any[] }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm"><ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" /> Waiting for approval</CardTitle>
          <CardDescription className="text-xs">Submitted posts, longest waiting first.</CardDescription>
        </div>
        <Link href="/dashboard/approvals" className="text-xs font-medium text-primary hover:underline">Approvals</Link>
      </CardHeader>
      <CardContent>
        {posts.length === 0 ? (
          <EmptyLine>Nothing is waiting for approval.</EmptyLine>
        ) : (
          <ul className="divide-y divide-border/60">
            {posts.map((p) => (
              <li key={p.id}>
                <Link href={`/dashboard/projects/posts/${p.id}`} className="flex items-center gap-3 rounded-md px-1 py-2 hover:bg-muted/50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">{p.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{p.project?.name}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">waiting {formatDistanceToNowStrict(new Date(p.updatedAt))}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function Workload({ rows }: { rows: any[] }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
        <div>
          <CardTitle className="text-sm">Team workload</CardTitle>
          <CardDescription className="text-xs">Open tasks per person, with how many are overdue.</CardDescription>
        </div>
        <Link href="/dashboard/performance?tab=workload" className="text-xs font-medium text-primary hover:underline">Team performance</Link>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <EmptyLine>No open tasks assigned to anyone.</EmptyLine>
        ) : (
          <HBarChart
            rows={rows.map((r) => ({
              key: String(r.id),
              label: r.overdue ? `${r.name} · ${r.overdue} overdue` : r.name,
              value: r.open,
              note: `${r.name}: ${r.open} open, ${r.overdue} overdue, ${r.done30} done in the last 30 days`,
            }))}
          />
        )}
      </CardContent>
    </Card>
  )
}

const ACTIVITY_TONE: Record<string, Tone> = {
  APPROVE: "success", CLIENT_APPROVE: "success", PUBLISH: "success", COMPLETED: "success",
  REJECT: "danger", REQUEST_CHANGES: "warning", CLIENT_REQUEST_CHANGES: "warning", REOPENED: "warning",
  SUBMIT: "info", SCHEDULE: "info", RESCHEDULE: "info", ASSIGNED: "info",
}

function Activity({ items }: { items: any[] }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Recent activity</CardTitle>
        <CardDescription className="text-xs">Approvals, scheduling, publishing and task progress.</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <EmptyLine>No activity yet.</EmptyLine>
        ) : (
          <ol className="space-y-0.5">
            {items.map((a) => (
              <li key={a.id}>
                <Link href={a.href} className="flex items-start gap-3 rounded-md px-1 py-1.5 hover:bg-muted/50">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", toneFill[ACTIVITY_TONE[a.action] ?? "neutral"])} aria-hidden="true" />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium text-foreground">{a.actor}</span> <span className="text-muted-foreground">{a.text}</span>{" "}
                    <span className="text-foreground">{a.subject}</span>
                  </span>
                  <time dateTime={a.at} className="shrink-0 text-xs text-muted-foreground" title={new Date(a.at).toLocaleString()}>
                    {formatDistanceToNowStrict(new Date(a.at), { addSuffix: true })}
                  </time>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
