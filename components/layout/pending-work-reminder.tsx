"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import { AlertTriangle, BellRing, CalendarClock, Forward, ShieldCheck, UserPlus, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { toneClasses, type Tone } from "@/lib/ui/status-tone"

interface Item {
  key: string
  kind: "approval" | "overdue" | "due_today" | "assigned" | "forwarded"
  title: string
  sub: string | null
  at: string | null
  href: string
}
interface Data {
  items: Item[]
  counts: { approvals: number; overdue: number; dueToday: number; assigned: number }
  total: number
}

const KIND: Record<Item["kind"], { label: string; tone: Tone; icon: typeof X }> = {
  overdue: { label: "Overdue", tone: "danger", icon: AlertTriangle },
  approval: { label: "Needs your approval", tone: "warning", icon: ShieldCheck },
  due_today: { label: "Due today", tone: "warning", icon: CalendarClock },
  forwarded: { label: "Handed over to you", tone: "info", icon: Forward },
  assigned: { label: "Assigned to you", tone: "info", icon: UserPlus },
}
const ORDER: Item["kind"][] = ["overdue", "approval", "forwarded", "assigned", "due_today"]

const fetcher = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error("pending work unavailable")
  return (await res.json()) as Data
}
const today = () => new Date().toISOString().slice(0, 10)

/**
 * A reminder that stays on screen until it is closed: work waiting on this person —
 * approvals, overdue and due-today tasks, and tasks assigned or handed over to them.
 * Closing hides exactly what was shown; anything new, or a new day, brings it back.
 * Non-blocking (not a modal), so it never stops someone from working.
 */
export function PendingWorkReminder({ userId }: { userId: number }) {
  const storageKey = `pending-work-dismissed:${userId}`
  const { data } = useSWR<Data>("/api/me/pending-work", fetcher, { refreshInterval: 60_000, revalidateOnFocus: true })
  const [dismissed, setDismissed] = useState<{ day: string; keys: string[] } | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      setDismissed(raw ? JSON.parse(raw) : null)
    } catch {
      setDismissed(null)
    }
    setReady(true)
  }, [storageKey])

  const unseen = useMemo(() => {
    if (!data) return []
    if (!dismissed || dismissed.day !== today()) return data.items
    const seen = new Set(dismissed.keys)
    return data.items.filter((i) => !seen.has(i.key))
  }, [data, dismissed])

  if (!ready || !data || unseen.length === 0) return null

  const close = () => {
    const next = { day: today(), keys: [...new Set([...(dismissed?.day === today() ? dismissed.keys : []), ...data.items.map((i) => i.key)])] }
    setDismissed(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      /* private mode: it simply shows again next load */
    }
  }
  const groups = ORDER.map((k) => ({ kind: k, items: data.items.filter((i) => i.kind === k) })).filter((g) => g.items.length)
  const c = data.counts

  return (
    <section
      role="region"
      aria-label="Work waiting on you"
      aria-live="polite"
      className="fixed inset-x-3 bottom-3 z-50 max-h-[70vh] overflow-hidden rounded-xl border border-border bg-card shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[24rem] animate-in slide-in-from-bottom-4 fade-in-0"
    >
      <header className="flex items-start gap-3 border-b border-border/70 bg-muted/40 px-4 py-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
          <BellRing className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-foreground">Waiting on you</h2>
          <p className="text-xs text-muted-foreground">
            {[c.overdue && `${c.overdue} overdue`, c.approvals && `${c.approvals} to approve`, c.assigned && `${c.assigned} new`, c.dueToday && `${c.dueToday} due today`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button
          type="button"
          onClick={close}
          className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Close reminder"
          title="Close — it comes back when something new arrives"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>
      <div className="max-h-[calc(70vh-4.5rem)] space-y-3 overflow-y-auto p-3">
        {groups.map(({ kind, items }) => {
          const k = KIND[kind]
          const Icon = k.icon
          return (
            <div key={kind}>
              <h3 className={cn("mb-1.5 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold", toneClasses[k.tone])}>
                <Icon className="size-3" aria-hidden="true" /> {k.label}
              </h3>
              <ul className="space-y-1">
                {items.map((i) => (
                  <li key={i.key}>
                    <Link href={i.href} className="block rounded-md px-2 py-1.5 hover:bg-muted">
                      <span className="block truncate text-sm text-foreground">{i.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {kind === "overdue" && i.at ? `Was due ${new Date(i.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : null}
                        {kind === "approval" && i.at ? `Waiting since ${new Date(i.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : null}
                        {kind === "due_today" && i.at ? `Due ${new Date(i.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : null}
                        {(kind === "assigned" || kind === "forwarded") && i.sub}
                        {(kind === "approval") && i.sub ? ` · ${i.sub}` : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
        {(c.overdue > data.items.filter((i) => i.kind === "overdue").length || c.approvals > data.items.filter((i) => i.kind === "approval").length) && (
          <div className="flex flex-wrap gap-3 border-t border-border/60 pt-2 text-xs">
            {c.overdue > 5 && <Link href="/dashboard/tasks?due=overdue" className="font-medium text-primary hover:underline">All {c.overdue} overdue tasks</Link>}
            {c.approvals > 5 && <Link href="/dashboard/approvals" className="font-medium text-primary hover:underline">All {c.approvals} approvals</Link>}
          </div>
        )}
      </div>
    </section>
  )
}
