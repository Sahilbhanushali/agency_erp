"use client"

import { useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import {
  CalendarClock, CheckCircle2, ChevronDown, FilePlus2, History, ListChecks, ListTodo, Pencil, Plus, Send, ShieldCheck,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { LoadError } from "@/components/load-error"
import { cn } from "@/lib/utils"
import { toneClasses, type Tone } from "@/lib/ui/status-tone"

interface Item {
  id: string
  at: string
  category: "created" | "workflow" | "edit" | "schedule" | "publish" | "media" | "task" | "todo"
  tone: Tone
  title: string
  actor: string | null
  from?: string | null
  to?: string | null
  note?: string | null
  details?: string[]
  href?: string | null
}

const ICON = {
  created: Plus, workflow: ShieldCheck, edit: Pencil, schedule: CalendarClock, publish: Send, media: FilePlus2, task: ListTodo, todo: ListChecks,
} as const

const FILTERS = [
  ["all", "Everything"],
  ["workflow", "Approvals"],
  ["edit", "Edits"],
  ["schedule", "Scheduling"],
  ["media", "Files"],
  ["work", "Tasks & to-dos"],
] as const

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load the timeline")
  return body as { items: Item[] }
}

/** Everything that happened to this post, oldest first, from recorded events only. */
export function PostTimeline({ postId }: { postId: string }) {
  const { data, error, isLoading, mutate } = useSWR(`/api/posts/${postId}/timeline`, fetcher)
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all")
  const [open, setOpen] = useState<Set<string>>(new Set())
  const items = (data?.items ?? []).filter((i) =>
    filter === "all" ? true : filter === "work" ? i.category === "task" || i.category === "todo" : filter === "schedule" ? i.category === "schedule" || i.category === "publish" : i.category === filter,
  )
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })
  return (
    <Card>
      <CardHeader className="space-y-3 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm"><History className="size-4 text-muted-foreground" aria-hidden="true" /> Timeline</CardTitle>
          <CardDescription className="text-xs">Who did what to this post and when — creation, edits, approvals, scheduling, publishing, files and related work.</CardDescription>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter the timeline">
          {FILTERS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
              className={cn("min-h-8 rounded-md border px-2.5 text-xs font-medium", filter === k ? "border-primary bg-primary/10 text-foreground" : "border-border/70 text-muted-foreground hover:bg-muted")}
            >
              {label}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {error && !data ? (
          <LoadError what="the timeline" error={error} onRetry={() => mutate()} />
        ) : isLoading && !data ? (
          <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">Nothing in this view yet.</p>
        ) : (
          // Its own scroll area: a busy post's history no longer stretches the whole page.
          <div className="-ml-1 max-h-[480px] overflow-y-auto overscroll-contain pl-4 pr-2 [scrollbar-width:thin]" tabIndex={0} role="region" aria-label="Timeline entries">
          <ol className="relative space-y-4 border-l border-border pl-6">
            {items.map((i) => {
              const Icon = i.category === "publish" && i.tone === "success" ? CheckCircle2 : ICON[i.category]
              const expandable = !!(i.note || i.details?.length || i.from || i.to)
              const expanded = open.has(i.id)
              return (
                <li key={i.id} className="relative">
                  <span className={cn("absolute -left-[37px] grid size-6 place-items-center rounded-full border ring-4 ring-card", toneClasses[i.tone])} aria-hidden="true">
                    <Icon className="size-3.5" />
                  </span>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p className="text-sm">
                      <span className="font-medium text-foreground">{i.href ? <Link href={i.href} className="hover:underline">{i.title}</Link> : i.title}</span>
                      {i.actor && <span className="text-muted-foreground"> · {i.actor}</span>}
                    </p>
                    <time dateTime={i.at} className="text-xs tabular-nums text-muted-foreground">
                      {new Date(i.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </time>
                  </div>
                  {(i.from || i.to) && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {i.from && <span className="line-through decoration-muted-foreground/60">{i.from}</span>}
                      {i.from && i.to && " → "}
                      {i.to && <span className="font-medium text-foreground">{i.to}</span>}
                    </p>
                  )}
                  {expandable && (i.note || i.details?.length) ? (
                    <>
                      <button type="button" onClick={() => toggle(i.id)} aria-expanded={expanded} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                        {expanded ? "Hide details" : "Details"}
                        <ChevronDown className={cn("size-3 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
                      </button>
                      {expanded && (
                        <div className="mt-1.5 space-y-1 rounded-md border border-border/60 bg-muted/40 p-2.5 text-xs">
                          {i.note && <p className="whitespace-pre-line text-foreground">“{i.note}”</p>}
                          {i.details?.map((d) => <p key={d} className="text-muted-foreground">{d}</p>)}
                        </div>
                      )}
                    </>
                  ) : null}
                </li>
              )
            })}
          </ol>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
