"use client"

import { useState } from "react"
import { Plus } from "lucide-react"
import { cn } from "@/lib/utils"
import { formatLabel } from "@/lib/content-calendar/schema"
import { FORMAT_DOT, STATUS_CHIP, dayOf, fmtDay, type PlanPost } from "./api"

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const iso = (d: Date) => d.toISOString().slice(0, 10)

/** The six-week grid shown for `month` (YYYY-MM): Monday on or before the 1st, 42 days. */
export function gridDays(month: string) {
  const first = new Date(`${month}-01T00:00:00Z`)
  const start = new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * 86_400_000)
  return Array.from({ length: 42 }, (_, i) => iso(new Date(start.getTime() + i * 86_400_000)))
}

function Chip({ post, onOpen, draggable }: { post: PlanPost; onOpen: (p: PlanPost) => void; draggable: boolean }) {
  const status = STATUS_CHIP[post.status] ?? STATUS_CHIP.DRAFT
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", post.id)
        e.dataTransfer.effectAllowed = "move"
      }}
      onClick={() => onOpen(post)}
      className="group/chip flex w-full min-w-0 items-start gap-1.5 rounded-md border border-border bg-card px-1.5 py-1 text-left text-[11px] leading-tight shadow-2xs hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      title={`${formatLabel(post.type)} · ${status.label} — ${post.title}`}
    >
      <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", FORMAT_DOT[post.type] ?? "bg-muted-foreground")} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium text-foreground">{post.title}</span>
        <span className="mt-0.5 flex items-center gap-1 text-muted-foreground">
          {formatLabel(post.type)}
          <span className={cn("rounded px-1 py-px text-[10px]", status.tone)}>{status.label}</span>
        </span>
      </span>
    </button>
  )
}

/**
 * Month view. Each day lists its posts; dragging a post to another day moves it (the
 * server refuses moves of scheduled or published posts, and says why). On a phone the
 * grid becomes an agenda list of the days that have something on them.
 */
export function MonthGrid({
  month,
  posts,
  canEdit,
  onOpen,
  onAdd,
  onMove,
}: {
  month: string
  posts: PlanPost[]
  canEdit: boolean
  onOpen: (post: PlanPost) => void
  onAdd: (date: string) => void
  onMove: (post: PlanPost, date: string) => void
}) {
  const [over, setOver] = useState<string | null>(null)
  const days = gridDays(month)
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
  const byDay = new Map<string, PlanPost[]>()
  for (const p of posts) {
    const d = dayOf(p.scheduledAt)
    if (d) byDay.set(d, [...(byDay.get(d) ?? []), p])
  }
  const inMonth = (d: string) => d.startsWith(month)
  const agenda = days.filter((d) => inMonth(d) && byDay.has(d))

  return (
    <>
      {/* Phone: agenda */}
      <ol className="space-y-3 sm:hidden" aria-label="Planned posts by day">
        {agenda.length === 0 && <li className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nothing planned this month.</li>}
        {agenda.map((d) => (
          <li key={d}>
            <h3 className={cn("mb-1.5 text-xs font-semibold", d === today && "text-primary")}>{fmtDay(d, { weekday: "short", day: "numeric", month: "short" })}</h3>
            <div className="space-y-1.5">{byDay.get(d)!.map((p) => <Chip key={p.id} post={p} onOpen={onOpen} draggable={false} />)}</div>
          </li>
        ))}
      </ol>

      {/* Tablet and up: grid */}
      <div className="hidden overflow-hidden rounded-xl border border-border sm:block">
        <div className="grid grid-cols-7 border-b border-border bg-muted/40 text-center text-[11px] font-medium text-muted-foreground" aria-hidden="true">
          {WEEKDAYS.map((d) => <div key={d} className="py-1.5">{d}</div>)}
        </div>
        <div className="grid grid-cols-7" role="grid" aria-label="Content calendar">
          {days.map((d) => {
            const list = byDay.get(d) ?? []
            return (
              <div
                key={d}
                role="gridcell"
                aria-label={`${fmtDay(d, { weekday: "long", day: "numeric", month: "long" })}: ${list.length} post${list.length === 1 ? "" : "s"}`}
                onDragOver={(e) => {
                  if (!canEdit) return
                  e.preventDefault()
                  setOver(d)
                }}
                onDragLeave={() => setOver((o) => (o === d ? null : o))}
                onDrop={(e) => {
                  e.preventDefault()
                  setOver(null)
                  const post = posts.find((p) => p.id === e.dataTransfer.getData("text/plain"))
                  if (post && dayOf(post.scheduledAt) !== d) onMove(post, d)
                }}
                className={cn(
                  "group/day relative min-h-28 border-b border-r border-border p-1.5 [&:nth-child(7n)]:border-r-0",
                  !inMonth(d) && "bg-muted/30",
                  over === d && "bg-primary/10 ring-2 ring-inset ring-primary/40",
                )}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className={cn("grid size-6 place-items-center rounded-full text-xs tabular-nums", d === today ? "bg-primary font-semibold text-primary-foreground" : inMonth(d) ? "text-foreground" : "text-muted-foreground/60")}>
                    {Number(d.slice(8))}
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onAdd(d)}
                      className="grid size-6 place-items-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/day:opacity-100"
                      aria-label={`Plan a post on ${fmtDay(d, { day: "numeric", month: "long" })}`}
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {list.map((p) => <Chip key={p.id} post={p} onOpen={onOpen} draggable={canEdit} />)}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
