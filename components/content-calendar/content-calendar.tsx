"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import useSWR, { useSWRConfig } from "swr"
import toast from "react-hot-toast"
import { ArrowLeft, ChevronLeft, ChevronRight, FileSpreadsheet, Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useCan } from "@/hooks/use-can"
import { PLAN_FORMATS } from "@/lib/content-calendar/schema"
import { FORMAT_DOT, api, fetcher, type CalendarData, type PlanPost } from "./api"
import { MonthGrid, gridDays } from "./month-grid"
import { PlanTable } from "./plan-table"
import { PlanPostDialog, type PlanDraft } from "./plan-post-dialog"
import { ImportDialog } from "./import-dialog"
import { IdeasPanel, MixPanel, RulesPanel, SourcesPanel } from "./side-panels"

const TABS = [
  { key: "calendar", label: "Calendar" },
  { key: "plan", label: "Plan" },
  { key: "ideas", label: "Ideas" },
  { key: "sources", label: "Sources" },
  { key: "rules", label: "Rules" },
  { key: "mix", label: "Mix check" },
] as const
type Tab = (typeof TABS)[number]["key"]

const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7)
const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}
const monthLabel = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })

/**
 * A project's content calendar, built on its posts: every planned row is a draft post on
 * its date, so planning, design, approval and scheduling are one record.
 * The month and tab live in the URL (?month=2027-01&tab=plan) so a view can be shared.
 */
export function ContentCalendar({ projectId }: { projectId: string }) {
  const [month, setMonth] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("calendar")
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const m = q.get("month")
    setMonth(m && /^\d{4}-\d{2}$/.test(m) ? m : thisMonth())
    const t = q.get("tab") as Tab | null
    if (t && TABS.some((x) => x.key === t)) setTab(t)
  }, [])
  useEffect(() => {
    if (!month) return
    const q = new URLSearchParams(window.location.search)
    q.set("month", month)
    q.set("tab", tab)
    window.history.replaceState(null, "", `?${q}`)
  }, [month, tab])

  const { can, ready } = useCan()
  const canCreate = ready && can("posts", "create")
  const canUpdate = ready && can("posts", "update")
  const canManageRules = ready && can("projects", "update")

  const range = useMemo(() => {
    if (!month) return null
    const days = gridDays(month)
    return { from: days[0], to: days[days.length - 1] }
  }, [month])
  const key = range ? `/api/projects/${projectId}/content/calendar?from=${range.from}&to=${range.to}` : null
  const { data, error, isLoading, mutate } = useSWR<CalendarData>(key, fetcher, { keepPreviousData: true })

  const { mutate: mutateKey } = useSWRConfig()
  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const [importing, setImporting] = useState(false)

  // The calendar range spans six weeks; the plan, sources and mix are about this month.
  const monthPosts = useMemo(() => (data && month ? data.posts.filter((p) => p.scheduledAt && new Date(p.scheduledAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).startsWith(month)) : []), [data, month])

  const move = async (post: PlanPost, date: string) => {
    // Shown moved at once; put back if the server refuses (e.g. it is already scheduled).
    await mutate(
      async (cur) => {
        await api(`/api/projects/${projectId}/content/calendar/posts/${post.id}`, { method: "PATCH", json: { date, expectedVersion: post.version } })
        return cur
      },
      {
        optimisticData: (cur) => ({ ...cur!, posts: (cur?.posts ?? []).map((p) => (p.id === post.id ? { ...p, scheduledAt: `${date}T06:30:00.000Z` } : p)) }),
        rollbackOnError: true,
        populateCache: false,
        revalidate: true,
      },
    ).catch((e) => toast.error(e instanceof Error ? e.message : "Could not move the post"))
  }

  if (!month) return null
  const project = data?.project
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/dashboard/projects/${projectId}`} className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden="true" /> {project?.name ?? "Project"}
          </Link>
          <h1 className="text-xl font-semibold tracking-tight">Content calendar</h1>
          <p className="text-xs text-muted-foreground">
            {project?.client ? `${project.client.company || project.client.name} · ` : ""}Plan posts by day. Each one is a draft that goes through design and approval.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && (
            <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
              <FileSpreadsheet className="mr-1.5 size-4" aria-hidden="true" /> Import sheet
            </Button>
          )}
          {canCreate && (
            <Button size="sm" onClick={() => setDraft({ date: null })}>
              <Plus className="mr-1.5 size-4" aria-hidden="true" /> Plan a post
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="size-9" onClick={() => setMonth(shift(month, -1))} aria-label="Previous month"><ChevronLeft className="size-4" aria-hidden="true" /></Button>
          <h2 className="min-w-40 text-center text-sm font-semibold" aria-live="polite">{monthLabel(month)}</h2>
          <Button variant="outline" size="icon" className="size-9" onClick={() => setMonth(shift(month, 1))} aria-label="Next month"><ChevronRight className="size-4" aria-hidden="true" /></Button>
          {month !== thisMonth() && <Button variant="ghost" size="sm" onClick={() => setMonth(thisMonth())}>Today</Button>}
          {isLoading && <Loader2 className="ml-1 size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
        </div>
        <ul className="flex flex-wrap gap-3 text-[11px] text-muted-foreground" aria-label="Format legend">
          {PLAN_FORMATS.map((f) => (
            <li key={f.value} className="flex items-center gap-1">
              <span className={cn("size-2 rounded-full", FORMAT_DOT[f.value])} aria-hidden="true" />{f.label}
              {data && <span className="tabular-nums">({monthPosts.filter((p) => p.type === f.value).length})</span>}
            </li>
          ))}
        </ul>
      </div>

      <nav role="tablist" aria-label="Calendar sections" className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1">
        {TABS.map((t) => {
          const badge =
            t.key === "mix" && data ? data.mix.brackets.length + data.mix.duplicateTitles.length + (data.mix.unverifiedSources ? 1 : 0)
            : t.key === "plan" && data ? data.unscheduled.length
            : 0
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "-mb-px flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                tab === t.key ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {badge > 0 && (
                <span className="rounded-full bg-amber-500/15 px-1.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300" title={t.key === "plan" ? "Posts without a date" : "Things to fix"}>
                  {badge}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      {error && !data ? (
        <div className="rounded-xl border border-border p-8 text-sm">
          <p className="font-medium">{error.message || "Could not load the content calendar"}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => mutate()}>Try again</Button>
        </div>
      ) : !data ? (
        <div className="grid h-96 place-items-center rounded-xl border border-border text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin" aria-label="Loading" /></div>
      ) : (
        <div role="tabpanel">
          {tab === "calendar" && (
            <div className="space-y-3">
              <MonthGrid month={month} posts={data.posts} canEdit={canUpdate} onOpen={(post) => setDraft({ post })} onAdd={(date) => setDraft({ date })} onMove={move} />
              {data.unscheduled.length > 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
                  <h3 className="mb-2 text-xs font-semibold">No date yet ({data.unscheduled.length})</h3>
                  <div className="flex flex-wrap gap-2">
                    {data.unscheduled.map((p) => (
                      <button key={p.id} type="button" onClick={() => setDraft({ post: p })} className="flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs hover:border-primary/50">
                        <span className={cn("size-1.5 rounded-full", FORMAT_DOT[p.type] ?? "bg-muted-foreground")} aria-hidden="true" />{p.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {data.posts.length === 0 && data.unscheduled.length === 0 && canCreate && (
                <p className="text-center text-sm text-muted-foreground">
                  Nothing planned for {monthLabel(month)}. Hover a day and press <span aria-hidden="true">+</span> to plan a post, or{" "}
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => setImporting(true)}>import your planning sheet</button>.
                </p>
              )}
            </div>
          )}
          {tab === "plan" && <PlanTable projectId={projectId} posts={monthPosts} unscheduled={data.unscheduled} canEdit={canUpdate} onChanged={() => mutate()} />}
          {tab === "ideas" && <IdeasPanel projectId={projectId} canEdit={canCreate} onSchedule={(idea) => setDraft({ idea, date: null })} />}
          {tab === "sources" && <SourcesPanel projectId={projectId} canEdit={canCreate} posts={[...monthPosts, ...data.unscheduled]} />}
          {tab === "rules" && <RulesPanel projectId={projectId} canManage={canManageRules} />}
          {tab === "mix" && <MixPanel mix={data.mix} posts={[...data.posts, ...data.unscheduled]} onOpen={(post) => setDraft({ post })} />}
        </div>
      )}

      <PlanPostDialog
        projectId={projectId}
        draft={draft}
        canEdit={draft?.post ? canUpdate : canCreate}
        onClose={() => setDraft(null)}
        onSaved={() => {
          void mutate()
          if (draft?.idea) void mutateKey(`/api/projects/${projectId}/content/ideas`)
        }}
      />
      <ImportDialog
        projectId={projectId}
        open={importing}
        onClose={() => setImporting(false)}
        onImported={(first) => {
          setImporting(false)
          if (first) setMonth(first.slice(0, 7))
          void mutate()
        }}
      />
    </div>
  )
}
