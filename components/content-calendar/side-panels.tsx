"use client"

import { useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import toast from "react-hot-toast"
import { AlertTriangle, ArrowDown, ArrowUp, CalendarPlus, CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { cn } from "@/lib/utils"
import { PLAN_FORMATS, SOURCE_STATUSES, SOURCE_STATUS_LABEL, formatLabel, type PlanFormat, type SourceStatus } from "@/lib/content-calendar/schema"
import type { MixCheck } from "@/lib/content-calendar/service"
import { FORMAT_DOT, api, dayOf, fetcher, fmtDay, type Idea, type PlanPost, type Rule, type Source } from "./api"

/** "Delete X?" — every delete names what it removes. */
function ConfirmDelete({ what, open, onCancel, onConfirm }: { what: string | null; open: boolean; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{what}”?</AlertDialogTitle>
          <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={async (e) => {
              e.preventDefault()
              setBusy(true)
              try {
                await onConfirm()
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy && <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />} Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong")
const Loading = () => <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading…</p>
const Failed = ({ retry }: { retry: () => void }) => (
  <div className="py-8 text-sm">
    <p className="font-medium">Could not load this list.</p>
    <Button variant="outline" size="sm" className="mt-2" onClick={retry}>Try again</Button>
  </div>
)

// ─── Ideas ─────────────────────────────────────────────────────────────────────

export function IdeasPanel({ projectId, canEdit, onSchedule }: { projectId: string; canEdit: boolean; onSchedule: (idea: Idea) => void }) {
  const key = `/api/projects/${projectId}/content/ideas`
  const { data, error, mutate } = useSWR<{ ideas: Idea[] }>(key, fetcher)
  const [title, setTitle] = useState("")
  const [format, setFormat] = useState<PlanFormat | "">("")
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<Idea | null>(null)

  const add = async () => {
    if (!title.trim()) return
    setAdding(true)
    try {
      await api(key, { json: { title: title.trim(), format: format || null } })
      setTitle("")
      await mutate()
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setAdding(false)
    }
  }

  if (error) return <Failed retry={() => mutate()} />
  if (!data) return <Loading />
  return (
    <section aria-labelledby="ideas-h" className="space-y-4">
      <div>
        <h2 id="ideas-h" className="text-sm font-semibold">Parked ideas</h2>
        <p className="text-xs text-muted-foreground">Ideas that did not fit a date yet. Schedule one to turn it into a draft post.</p>
      </div>
      {canEdit && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void add() }}>
          <Label htmlFor="idea-title" className="sr-only">New idea</Label>
          <Input id="idea-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Mason's hands photo essay" maxLength={191} className="min-w-0 flex-1" />
          <select value={format} onChange={(e) => setFormat(e.target.value as PlanFormat | "")} aria-label="Format" className="h-9 rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Any format</option>
            {PLAN_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
          <Button type="submit" disabled={adding || !title.trim()}>{adding ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />} Park idea</Button>
        </form>
      )}
      {data.ideas.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No parked ideas. Park one above, or import them with your planning sheet.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {data.ideas.map((idea) => (
            <li key={idea.id} className="flex flex-wrap items-start gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{idea.title}</p>
                {idea.hook && idea.hook !== idea.title && <p className="text-xs text-muted-foreground">Hook: {idea.hook}</p>}
                {idea.outline && <p className="line-clamp-2 text-xs text-muted-foreground">{idea.outline}</p>}
                <p className="mt-1 text-[11px] text-muted-foreground">{idea.format ? formatLabel(idea.format) : "Any format"}{idea.createdBy?.name ? ` · parked by ${idea.createdBy.name}` : ""}</p>
              </div>
              {canEdit && (
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => onSchedule(idea)}><CalendarPlus className="mr-1 size-3.5" aria-hidden="true" /> Schedule</Button>
                  <Button size="icon" variant="ghost" className="size-9 text-muted-foreground hover:text-destructive" aria-label={`Delete idea ${idea.title}`} onClick={() => setDeleting(idea)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDelete
        what={deleting?.title ?? null}
        open={!!deleting}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          try {
            await api(`${key}/${deleting!.id}`, { method: "DELETE" })
            setDeleting(null)
            await mutate()
          } catch (e) {
            toast.error(errorText(e))
          }
        }}
      />
    </section>
  )
}

// ─── Rules & gates ─────────────────────────────────────────────────────────────

export function RulesPanel({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const key = `/api/projects/${projectId}/content/rules`
  const { data, error, mutate } = useSWR<{ rules: Rule[] }>(key, fetcher)
  const [title, setTitle] = useState("")
  const [detail, setDetail] = useState("")
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<Rule | null>(null)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await mutate()
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const move = (i: number, dir: -1 | 1) => {
    const list = data!.rules
    const a = list[i], b = list[i + dir]
    if (!a || !b) return
    void run(async () => {
      await api(`${key}/${a.id}`, { method: "PATCH", json: { position: b.position } })
      await api(`${key}/${b.id}`, { method: "PATCH", json: { position: a.position } })
    })
  }

  if (error) return <Failed retry={() => mutate()} />
  if (!data) return <Loading />
  const active = data.rules.filter((r) => r.active).length
  return (
    <section aria-labelledby="rules-h" className="space-y-4">
      <div>
        <h2 id="rules-h" className="text-sm font-semibold">Rules &amp; gates</h2>
        <p className="text-xs text-muted-foreground">
          Every active rule is a checklist item a reviewer must tick on each post before it can be approved.
          {active > 0 ? ` ${active} active.` : " With no rules, approval works as before."}
        </p>
      </div>
      {canManage && (
        <form className="grid gap-2 sm:grid-cols-[14rem_1fr_auto]" onSubmit={(e) => { e.preventDefault(); if (title.trim()) void run(async () => { await api(key, { json: { title: title.trim(), detail: detail.trim() || null } }); setTitle(""); setDetail("") }) }}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Rule, e.g. No safety claims" aria-label="Rule name" maxLength={191} />
          <Input value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="What it means for this calendar" aria-label="What the rule means" maxLength={4000} />
          <Button type="submit" disabled={busy || !title.trim()}><Plus className="size-4" aria-hidden="true" /> Add rule</Button>
        </form>
      )}
      {data.rules.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No rules yet. Add the client&apos;s non-negotiables — or import them from the planning sheet&apos;s Rules tab.</p>
      ) : (
        <ol className="divide-y divide-border rounded-xl border border-border">
          {data.rules.map((r, i) => (
            <li key={r.id} className={cn("flex items-start gap-3 p-3", !r.active && "opacity-60")}>
              <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{r.title}</p>
                {r.detail && <p className="text-xs text-muted-foreground">{r.detail}</p>}
              </div>
              {canManage && (
                <div className="flex shrink-0 items-center gap-1">
                  <Button size="icon" variant="ghost" className="size-8" aria-label={`Move ${r.title} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-3.5" aria-hidden="true" /></Button>
                  <Button size="icon" variant="ghost" className="size-8" aria-label={`Move ${r.title} down`} disabled={busy || i === data.rules.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-3.5" aria-hidden="true" /></Button>
                  <Switch checked={r.active} aria-label={`${r.title} is ${r.active ? "on" : "off"}`} onCheckedChange={(active) => void run(() => api(`${key}/${r.id}`, { method: "PATCH", json: { active } }))} />
                  <Button size="icon" variant="ghost" className="size-8 text-muted-foreground hover:text-destructive" aria-label={`Delete rule ${r.title}`} onClick={() => setDeleting(r)}><Trash2 className="size-3.5" aria-hidden="true" /></Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <ConfirmDelete
        what={deleting?.title ?? null}
        open={!!deleting}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          await run(() => api(`${key}/${deleting!.id}`, { method: "DELETE" }))
          setDeleting(null)
        }}
      />
    </section>
  )
}

// ─── Trends & sources ──────────────────────────────────────────────────────────

const STATUS_TONE: Record<SourceStatus, string> = {
  VERIFIED: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  RECHECK: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  UNVERIFIED: "bg-muted text-muted-foreground",
}

export function SourcesPanel({ projectId, canEdit, posts }: { projectId: string; canEdit: boolean; posts: PlanPost[] }) {
  const key = `/api/projects/${projectId}/content/sources`
  const { data, error, mutate } = useSWR<{ sources: Source[] }>(key, fetcher)
  const [form, setForm] = useState({ category: "", item: "", source: "" })
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<Source | null>(null)
  const [linking, setLinking] = useState<string | null>(null)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await mutate()
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (error) return <Failed retry={() => mutate()} />
  if (!data) return <Loading />
  const groups = new Map<string, Source[]>()
  for (const s of data.sources) groups.set(s.category, [...(groups.get(s.category) ?? []), s])

  return (
    <section aria-labelledby="sources-h" className="space-y-4">
      <div>
        <h2 id="sources-h" className="text-sm font-semibold">Trends &amp; sources</h2>
        <p className="text-xs text-muted-foreground">Facts, figures and dates the calendar relies on, where each came from, and whether it is verified. Link each to the posts that use it.</p>
      </div>
      {canEdit && (
        <form
          className="grid gap-2 sm:grid-cols-[10rem_1fr_14rem_auto]"
          onSubmit={(e) => {
            e.preventDefault()
            if (form.item.trim()) void run(async () => { await api(key, { json: { category: form.category.trim() || "General", item: form.item.trim(), source: form.source.trim() || null } }); setForm({ category: form.category, item: "", source: "" }) })
          }}
        >
          <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Type, e.g. Scheme" aria-label="Category" maxLength={80} list="source-categories" />
          <datalist id="source-categories">{[...groups.keys()].map((c) => <option key={c} value={c} />)}</datalist>
          <Input value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} placeholder="The fact or update" aria-label="Fact or update" />
          <Input value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} placeholder="Source (link or publication)" aria-label="Source" />
          <Button type="submit" disabled={busy || !form.item.trim()}><Plus className="size-4" aria-hidden="true" /> Add</Button>
        </form>
      )}
      {data.sources.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No sources yet. Add the facts your posts quote, so someone can verify them before publishing.</p>
      ) : (
        [...groups].map(([category, list]) => (
          <div key={category}>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{category}</h3>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {list.map((s) => (
                <li key={s.id} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-start gap-2">
                    <p className="min-w-0 flex-1 text-sm">{s.item}</p>
                    {canEdit ? (
                      <select
                        value={s.status}
                        aria-label={`Status of ${s.item.slice(0, 40)}`}
                        onChange={(e) => void run(() => api(`${key}/${s.id}`, { method: "PATCH", json: { status: e.target.value } }))}
                        className={cn("h-8 rounded-md border-0 px-2 text-xs font-medium", STATUS_TONE[s.status])}
                      >
                        {SOURCE_STATUSES.map((st) => <option key={st} value={st}>{SOURCE_STATUS_LABEL[st]}</option>)}
                      </select>
                    ) : (
                      <span className={cn("rounded px-2 py-1 text-xs font-medium", STATUS_TONE[s.status])}>{SOURCE_STATUS_LABEL[s.status]}</span>
                    )}
                    {canEdit && (
                      <Button size="icon" variant="ghost" className="size-8 text-muted-foreground hover:text-destructive" aria-label={`Delete source ${s.item.slice(0, 40)}`} onClick={() => setDeleting(s)}>
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  {s.source && <p className="break-words text-xs text-muted-foreground">Source: {s.source}</p>}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground">Used in:</span>
                    {s.posts.map((p) => (
                      <Link key={p.id} href={`/dashboard/projects/posts/${p.id}`} className="rounded bg-muted px-1.5 py-0.5 hover:underline">
                        {p.scheduledAt ? `${fmtDay(dayOf(p.scheduledAt)!)} · ` : ""}{p.title}
                      </Link>
                    ))}
                    {s.posts.length === 0 && <span className="text-muted-foreground">{s.usedIn ?? "no posts linked"}</span>}
                    {canEdit && posts.length > 0 && (
                      linking === s.id ? (
                        <select
                          autoFocus
                          aria-label="Link a post"
                          defaultValue=""
                          onBlur={() => setLinking(null)}
                          onChange={(e) => {
                            const id = e.target.value
                            setLinking(null)
                            if (id) void run(() => api(`${key}/${s.id}`, { method: "PATCH", json: { postIds: [...s.posts.map((p) => p.id), id] } }))
                          }}
                          className="h-7 max-w-56 rounded-md border border-input bg-background px-1 text-xs"
                        >
                          <option value="">Choose a post…</option>
                          {posts.filter((p) => !s.posts.some((x) => x.id === p.id)).map((p) => (
                            <option key={p.id} value={p.id}>{p.scheduledAt ? `${fmtDay(dayOf(p.scheduledAt)!)} · ` : ""}{p.title.slice(0, 60)}</option>
                          ))}
                        </select>
                      ) : (
                        <button type="button" onClick={() => setLinking(s.id)} className="rounded px-1.5 py-0.5 text-primary hover:bg-primary/10">+ Link post</button>
                      )
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      <ConfirmDelete
        what={deleting ? deleting.item.slice(0, 60) : null}
        open={!!deleting}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          await run(() => api(`${key}/${deleting!.id}`, { method: "DELETE" }))
          setDeleting(null)
        }}
      />
    </section>
  )
}

// ─── Mix check ─────────────────────────────────────────────────────────────────

export function MixPanel({ mix, onOpen, posts }: { mix: MixCheck; onOpen: (p: PlanPost) => void; posts: PlanPost[] }) {
  const max = Math.max(1, ...mix.byWeek.map((w) => w.count))
  const find = (id: string) => posts.find((p) => p.id === id)
  const issues = mix.brackets.length + mix.duplicateTitles.length + (mix.unverifiedSources > 0 ? 1 : 0)
  return (
    <section aria-labelledby="mix-h" className="space-y-5">
      <div>
        <h2 id="mix-h" className="text-sm font-semibold">Mix check</h2>
        <p className="text-xs text-muted-foreground">Counted from the six weeks on the calendar and the posts without a date. Updates as you plan.</p>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border p-3">
          <dt className="text-xs text-muted-foreground">Posts</dt>
          <dd className="text-2xl font-semibold tabular-nums">{mix.total}</dd>
        </div>
        {PLAN_FORMATS.filter((f) => mix.byType[f.value]).map((f) => (
          <div key={f.value} className="rounded-xl border border-border p-3">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className={cn("size-2 rounded-full", FORMAT_DOT[f.value])} aria-hidden="true" />{f.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">
              {mix.byType[f.value]}
              <span className="ml-1 text-xs font-normal text-muted-foreground">{Math.round((mix.byType[f.value] / Math.max(1, mix.total)) * 100)}%</span>
            </dd>
          </div>
        ))}
      </dl>

      {mix.byWeek.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-semibold">Posts per week</h3>
          <ul className="space-y-1.5" aria-label="Posts per week">
            {mix.byWeek.map((w) => (
              <li key={w.weekStart} className="grid grid-cols-[6.5rem_1fr_2rem] items-center gap-2 text-xs">
                <span className="text-muted-foreground">Week of {fmtDay(w.weekStart)}</span>
                <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(w.count / max) * 100}%` }} />
                </span>
                <span className="text-right font-medium tabular-nums">{w.count}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="mb-2 text-xs font-semibold">Before publishing {issues > 0 && <span className="ml-1 rounded-full bg-amber-500/15 px-1.5 text-amber-800 dark:text-amber-300">{issues}</span>}</h3>
        <ul className="space-y-2 text-sm">
          {mix.brackets.map((b) => (
            <li key={b.postId} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                <button type="button" className="font-medium hover:underline" onClick={() => { const p = find(b.postId); if (p) onOpen(p) }}>{b.title}</button>
                {b.date && <span className="text-muted-foreground"> · {fmtDay(b.date)}</span>} still has {b.items.join(", ")}
              </span>
            </li>
          ))}
          {mix.duplicateTitles.map((d) => (
            <li key={d.title} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>“{d.title}” is planned {d.postIds.length} times — the calendar should not repeat an idea.</span>
            </li>
          ))}
          {mix.unverifiedSources > 0 && (
            <li className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>{mix.unverifiedSources} source{mix.unverifiedSources === 1 ? "" : "s"} used by these posts {mix.unverifiedSources === 1 ? "is" : "are"} not verified yet.</span>
            </li>
          )}
          {mix.longestGap && mix.longestGap.days >= 3 && (
            <li className="flex items-start gap-2 text-muted-foreground">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>Longest gap: {mix.longestGap.days} days with nothing planned ({fmtDay(mix.longestGap.from)} – {fmtDay(mix.longestGap.to)}).</span>
            </li>
          )}
          {mix.crowdedDays.map((d) => (
            <li key={d.date} className="flex items-start gap-2 text-muted-foreground">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{fmtDay(d.date)} has {d.count} posts.</span>
            </li>
          ))}
          {issues === 0 && !(mix.longestGap && mix.longestGap.days >= 3) && mix.crowdedDays.length === 0 && (
            <li className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-4" aria-hidden="true" /> Nothing to fix.</li>
          )}
        </ul>
      </div>
    </section>
  )
}
