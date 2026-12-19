"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import toast from "react-hot-toast"
import {
  AlarmClock, AlertTriangle, BellRing, Check, CheckCheck, ChevronDown, CircleCheck, Clock, FilePenLine, Forward,
  Hand, Loader2, MessageSquareWarning, Settings2, ShieldCheck, UserPlus, Volume2, VolumeX, X,
} from "lucide-react"
import { soundOptions, useNotificationPrefs } from "@/components/notifications/use-notification-prefs"
import { playAlertSound, primeAlertSound } from "@/components/layout/alert-sound"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import type { Reminder, ReminderFeed, ReminderGroup, ReminderKind } from "@/lib/reminders/feed"

export const REMINDERS_KEY = "/api/me/pending-work"

const fetcher = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error("reminders unavailable")
  return (await res.json()) as ReminderFeed
}

/** Shared with the tab-title badge, so both read one request. */
export function useReminders() {
  return useSWR<ReminderFeed>(REMINDERS_KEY, fetcher, { refreshInterval: 60_000, revalidateOnFocus: true })
}

const KIND: Record<ReminderKind, { icon: typeof X; tone: string }> = {
  task_overdue: { icon: AlertTriangle, tone: "text-red-600 bg-red-500/10 dark:text-red-400" },
  task_due_today: { icon: Clock, tone: "text-amber-700 bg-amber-500/10 dark:text-amber-400" },
  task_due_soon: { icon: Clock, tone: "text-muted-foreground bg-muted" },
  task_new: { icon: UserPlus, tone: "text-blue-700 bg-blue-500/10 dark:text-blue-400" },
  task_handover: { icon: Forward, tone: "text-blue-700 bg-blue-500/10 dark:text-blue-400" },
  post_changes: { icon: MessageSquareWarning, tone: "text-red-600 bg-red-500/10 dark:text-red-400" },
  post_draft: { icon: FilePenLine, tone: "text-violet-700 bg-violet-500/10 dark:text-violet-400" },
  approval: { icon: ShieldCheck, tone: "text-amber-700 bg-amber-500/10 dark:text-amber-400" },
  update_done: { icon: CircleCheck, tone: "text-emerald-700 bg-emerald-500/10 dark:text-emerald-400" },
  update_blocked: { icon: Hand, tone: "text-red-600 bg-red-500/10 dark:text-red-400" },
  update_overdue: { icon: AlertTriangle, tone: "text-amber-700 bg-amber-500/10 dark:text-amber-400" },
  update_client: { icon: MessageSquareWarning, tone: "text-blue-700 bg-blue-500/10 dark:text-blue-400" },
}
const GROUPS: { key: ReminderGroup; label: string; empty: string }[] = [
  { key: "mine", label: "Your work", empty: "Nothing due — you're all caught up." },
  { key: "decide", label: "To approve", empty: "No approvals waiting on you." },
  { key: "updates", label: "Updates", empty: "No new updates on work you assigned." },
]

interface Memory {
  /** Day the `seen` list belongs to: a new day brings outstanding work back up. */
  day: string
  /** Items already shown, so the panel only opens by itself for something new. */
  seen: string[]
  /** Updates marked as seen — gone from the list. */
  read: string[]
  snoozeUntil: number
}
const today = () => new Date().toLocaleDateString("en-CA")
const blank = (): Memory => ({ day: today(), seen: [], read: [], snoozeUntil: 0 })
const ago = (iso: string | null) => {
  if (!iso) return ""
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (m < 1) return "just now"
  if (m < 60) return `${m}m ago`
  if (m < 1440) return `${Math.round(m / 60)}h ago`
  return `${Math.round(m / 1440)}d ago`
}

/**
 * The signed-in person's reminders. Their own work stays until it is done; closing only
 * folds the panel into a small pill, and it opens by itself when something new or urgent
 * arrives (or on a new day while work is still open). Snooze holds it closed for a while.
 * Never modal: it doesn't stop anyone working.
 */
export function PendingWorkReminder({ userId }: { userId: number }) {
  const storageKey = `reminders:v2:${userId}`
  const { data, mutate } = useReminders()
  const [mem, setMem] = useState<Memory | null>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<ReminderGroup>("mine")
  const [busy, setBusy] = useState<string | null>(null)
  // The person's own settings (Profile → Notifications). Nothing happens on its own until
  // they are known, so a "popup off" setting never flashes the panel open first.
  const { effective: prefs, update: updatePrefs } = useNotificationPrefs()

  useEffect(() => {
    let m = blank()
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        const { muted, ...rest } = JSON.parse(raw)
        m = { ...blank(), ...rest }
        // The mute button used to be remembered in this browser only; carry it over to the
        // account setting once, so nobody who muted it hears it again.
        if (muted === true) {
          void updatePrefs({ sound: false }).catch(() => {})
          localStorage.setItem(storageKey, JSON.stringify(m))
        }
      }
    } catch {
      /* unreadable: start fresh */
    }
    if (m.day !== today()) m = { ...m, day: today(), seen: [] }
    setMem(m)
  }, [storageKey, updatePrefs])

  const save = useCallback(
    (next: Memory) => {
      setMem(next)
      try {
        localStorage.setItem(storageKey, JSON.stringify({ ...next, read: next.read.slice(-400), seen: next.seen.slice(-400) }))
      } catch {
        /* private mode: memory lasts for this page only */
      }
    },
    [storageKey],
  )

  const items = useMemo(() => {
    if (!data || !mem) return []
    const read = new Set(mem.read)
    return data.items.filter((i) => i.group !== "updates" || !read.has(i.key))
  }, [data, mem])
  const byGroup = useMemo(() => {
    const g: Record<ReminderGroup, Reminder[]> = { mine: [], decide: [], updates: [] }
    for (const i of items) g[i.group].push(i)
    return g
  }, [items])
  const urgent = items.filter((i) => i.urgent).length
  const actionable = byGroup.mine.length + byGroup.decide.length

  useEffect(() => primeAlertSound(), [])

  // Open by default: on every page load the panel starts open while anything is on the
  // list (not snoozed). Minimising holds for the rest of the visit. Settings can limit
  // this to new items only ("new") or keep it to the pill ("off").
  const openedOnLoad = useRef(false)
  useEffect(() => {
    if (openedOnLoad.current || !mem || !prefs || !items.length) return
    openedOnLoad.current = true
    if (prefs.popup !== "always" || Date.now() < mem.snoozeUntil) return
    setTab((["mine", "decide", "updates"] as const).find((g) => items.some((i) => i.group === g && i.urgent)) ?? items[0].group)
    setOpen(true)
  }, [items, mem, prefs])

  // Something not shown before: sound the alert once and open the panel — unless snoozed,
  // and only as far as the person's settings allow.
  const alerted = useRef(new Set<string>())
  useEffect(() => {
    if (!mem || !prefs || !items.length || Date.now() < mem.snoozeUntil) return
    const seen = new Set(mem.seen)
    const fresh = items.filter((i) => !seen.has(i.key) && !alerted.current.has(i.key))
    if (!fresh.length) return
    for (const i of fresh) alerted.current.add(i.key)
    if (prefs.sound) {
      const kind = fresh.some((i) => i.urgent) ? "urgent" : "normal"
      void playAlertSound(kind, soundOptions(prefs, kind))
    }
    if (!open && prefs.popup !== "off") {
      setTab((fresh.find((i) => i.urgent) ?? fresh[0]).group)
      setOpen(true)
    }
  }, [items, mem, open, prefs])

  if (!data || !mem || items.length === 0) return null
  const soundOn = prefs?.sound ?? true

  const collapse = () => {
    save({ ...mem, seen: [...new Set([...mem.seen, ...items.map((i) => i.key)])] })
    setOpen(false)
  }
  const snooze = (ms: number, label: string) => {
    save({ ...mem, seen: [...new Set([...mem.seen, ...items.map((i) => i.key)])], snoozeUntil: Date.now() + ms })
    setOpen(false)
    toast(`Reminders snoozed ${label}`, { icon: "⏰" })
  }
  const markRead = (keys: string[]) => save({ ...mem, read: [...new Set([...mem.read, ...keys])], seen: [...new Set([...mem.seen, ...keys])] })

  const setStatus = async (item: Reminder, status: "IN_PROGRESS" | "DONE") => {
    if (!item.taskId) return
    setBusy(item.key)
    try {
      const res = await fetch(`/api/tasks/${item.taskId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? "Could not update the task")
      toast.success(status === "DONE" ? `Done: ${item.title}` : `Started: ${item.title}`)
      await mutate()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the task")
    } finally {
      setBusy(null)
    }
  }

  const summary = [
    data.counts.overdue && `${data.counts.overdue} overdue`,
    byGroup.decide.length && `${data.counts.approvals} to approve`,
    byGroup.mine.length && `${byGroup.mine.length} on your plate`,
    byGroup.updates.length && `${byGroup.updates.length} update${byGroup.updates.length === 1 ? "" : "s"}`,
  ].filter(Boolean).join(" · ")

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setTab((["mine", "decide", "updates"] as const).find((g) => byGroup[g].some((i) => i.urgent)) ?? (["mine", "decide", "updates"] as const).find((g) => byGroup[g].length) ?? "mine")
          setOpen(true)
        }}
        className="fixed bottom-4 right-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card py-2 pl-3 pr-4 text-sm font-medium shadow-lg transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Open reminders: ${summary}`}
      >
        <span className="relative">
          <BellRing className={cn("size-4", urgent ? "text-red-600 dark:text-red-400" : "text-muted-foreground")} aria-hidden="true" />
          {urgent > 0 && <span className="absolute -right-1 -top-1 size-2 rounded-full bg-red-500 ring-2 ring-card" aria-hidden="true" />}
        </span>
        {actionable > 0 ? `${actionable} waiting on you` : `${byGroup.updates.length} update${byGroup.updates.length === 1 ? "" : "s"}`}
        {Date.now() < mem.snoozeUntil && <AlarmClock className="size-3.5 text-muted-foreground" aria-label="snoozed" />}
      </button>
    )
  }

  const list = byGroup[tab]
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="reminders-title"
      className="fixed inset-x-3 bottom-3 z-40 flex max-h-[min(36rem,75dvh)] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl animate-in slide-in-from-bottom-4 fade-in-0 sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[26rem]"
      onKeyDown={(e) => e.key === "Escape" && collapse()}
    >
      <header className="flex items-start gap-3 px-4 pb-2 pt-3.5">
        <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-full", urgent ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-primary/10 text-primary")}>
          <BellRing className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="reminders-title" className="text-sm font-semibold">Your reminders</h2>
          <p className="text-xs text-muted-foreground">{summary || "All caught up"}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            // Saved to the account, so it follows the person to every browser.
            void updatePrefs({ sound: !soundOn }).catch(() => toast.error("Could not save the sound setting"))
            if (!soundOn) void playAlertSound("normal", { ...soundOptions(prefs, "normal"), preview: true })
          }}
          className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={soundOn ? "Mute alert sound" : "Turn alert sound on"}
          aria-pressed={!soundOn}
          title={soundOn ? "Alert sound is on" : "Alert sound is off"}
        >
          {!soundOn ? <VolumeX className="size-4" aria-hidden="true" /> : <Volume2 className="size-4" aria-hidden="true" />}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Snooze reminders">
              <AlarmClock className="size-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="text-xs">Don&apos;t pop up for…</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => snooze(60 * 60_000, "for 1 hour")}>1 hour</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => snooze(3 * 60 * 60_000, "for 3 hours")}>3 hours</DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                const t = new Date()
                t.setDate(t.getDate() + 1)
                t.setHours(9, 0, 0, 0)
                snooze(t.getTime() - Date.now(), "until 9 am tomorrow")
              }}
            >
              Until tomorrow, 9 am
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/dashboard/profile?tab=notifications" onClick={collapse}>
                <Settings2 className="mr-2 size-3.5" aria-hidden="true" />
                Notification settings
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="button" onClick={collapse} className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Minimise reminders" title="Minimise — opens again when something new arrives">
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      </header>

      <div role="tablist" aria-label="Reminder groups" className="flex gap-1 border-b border-border px-3">
        {GROUPS.filter((g) => byGroup[g.key].length || g.key === tab).map((g) => {
          const n = byGroup[g.key].length
          const hot = byGroup[g.key].some((i) => i.urgent)
          return (
            <button
              key={g.key}
              type="button"
              role="tab"
              aria-selected={tab === g.key}
              onClick={() => setTab(g.key)}
              className={cn(
                "relative -mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                tab === g.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {g.label}
              <span className={cn("min-w-5 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums", hot ? "bg-red-500 text-white" : "bg-muted text-muted-foreground")}>{n}</span>
            </button>
          )
        })}
      </div>

      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {list.length === 0 ? (
          <p className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-muted-foreground">
            <Check className="size-4 text-emerald-600" aria-hidden="true" /> {GROUPS.find((g) => g.key === tab)!.empty}
          </p>
        ) : (
          <ul className="space-y-1">
            {list.map((item) => {
              const k = KIND[item.kind]
              const Icon = k.icon
              return (
                <li key={item.key} className="group rounded-xl p-2.5 transition-colors hover:bg-muted/60">
                  <div className="flex gap-3">
                    <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg", k.tone)}>
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link href={item.href} onClick={collapse} className="line-clamp-2 text-sm font-medium leading-snug hover:underline">
                        {item.title}
                      </Link>
                      {item.context && <p className="truncate text-xs text-muted-foreground">{item.context}</p>}
                      <p className={cn("mt-0.5 text-xs", item.urgent ? "font-medium text-red-600 dark:text-red-400" : "text-foreground/80")}>{item.detail}</p>
                      {(item.actions.length > 0 || item.group === "updates") && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {item.actions.map((a) =>
                            a.type === "status" ? (
                              <button
                                key={a.label}
                                type="button"
                                disabled={busy === item.key}
                                onClick={() => setStatus(item, a.status!)}
                                className={cn(
                                  "inline-flex min-h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                                  a.status === "DONE" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400" : "border-border bg-background hover:bg-muted",
                                )}
                              >
                                {busy === item.key ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : a.status === "DONE" ? <Check className="size-3" aria-hidden="true" /> : null}
                                {a.label}
                              </button>
                            ) : (
                              <Link key={a.label} href={item.href} onClick={collapse} className="inline-flex min-h-8 items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                {a.label}
                              </Link>
                            ),
                          )}
                          {item.group === "updates" && (
                            <button type="button" onClick={() => markRead([item.key])} className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                              <CheckCheck className="size-3" aria-hidden="true" /> Seen
                            </button>
                          )}
                          <span className="ml-auto text-[11px] text-muted-foreground">{["update_done", "update_blocked", "update_client", "approval", "task_new", "task_handover"].includes(item.kind) ? ago(item.at) : ""}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-4 py-2 text-xs">
        {tab === "mine" && <Link href="/dashboard/tasks" onClick={collapse} className="font-medium text-primary hover:underline">{data.more.overdue ? `All ${data.counts.overdue} overdue tasks` : "Open my tasks"}</Link>}
        {tab === "decide" && <Link href="/dashboard/approvals" onClick={collapse} className="font-medium text-primary hover:underline">{data.more.approvals ? `All ${data.counts.approvals} approvals` : "Open approvals"}</Link>}
        {tab === "updates" && (
          <>
            {data.more.teamOverdue > 0 && <span className="text-muted-foreground">{data.more.teamOverdue} task{data.more.teamOverdue === 1 ? "" : "s"} you assigned are overdue</span>}
            {list.length > 0 && (
              <button type="button" onClick={() => markRead(list.map((i) => i.key))} className="ml-auto font-medium text-primary hover:underline">
                Mark all seen
              </button>
            )}
          </>
        )}
      </footer>
    </section>
  )
}
