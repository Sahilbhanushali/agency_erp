"use client"

import type { MixCheck } from "@/lib/content-calendar/service"
import type { PlanFormat, SourceStatus } from "@/lib/content-calendar/schema"

/** One planned post as the calendar API returns it. */
export interface PlanPost {
  id: string
  title: string
  type: string
  status: string
  version: number
  scheduledAt: string | null
  hook: string | null
  visualDirection: string | null
  contentOutline: string | null
  referenceUrl: string | null
  caption: string | null
  requiresClientApproval: boolean
  assignedTo: { id: number; name: string | null; avatar: string | null } | null
  contentSources: { id: string; status: string }[]
}

export interface CalendarData {
  project: { id: string; name: string; type: string; client: { id: string; name: string; company: string | null } | null } | null
  posts: PlanPost[]
  unscheduled: PlanPost[]
  mix: MixCheck
}

export interface Rule { id: string; title: string; detail: string | null; active: boolean; position: number }
export interface Source {
  id: string
  category: string
  item: string
  source: string | null
  status: SourceStatus
  usedIn: string | null
  posts: { id: string; title: string; scheduledAt: string | null }[]
}
export interface Idea { id: string; title: string; hook: string | null; outline: string | null; format: PlanFormat | null; createdBy: { id: number; name: string | null } | null }

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

/** JSON in, JSON out; a failure throws with the server's own message. */
export async function api<T = unknown>(url: string, init?: { method?: string; json?: unknown; form?: FormData }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? (init?.json || init?.form ? "POST" : "GET"),
    headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.form,
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? "Something went wrong")
  return body as T
}
export const fetcher = <T,>(url: string) => api<T>(url)

/** The day a post sits on, in the agency's timezone. */
export const dayOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : null)
export const fmtDay = (iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  new Date(`${iso}T12:00:00+05:30`).toLocaleDateString("en-IN", { ...opts, timeZone: "Asia/Kolkata" })

/** Workflow status → a short label and tone for chips. */
export const STATUS_CHIP: Record<string, { label: string; tone: string }> = {
  DRAFT: { label: "Draft", tone: "bg-muted text-muted-foreground" },
  SUBMITTED: { label: "In review", tone: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  RESUBMITTED: { label: "In review", tone: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  NEEDS_MINOR_CHANGE: { label: "Changes", tone: "bg-red-500/15 text-red-700 dark:text-red-300" },
  REJECTED: { label: "Rejected", tone: "bg-red-500/15 text-red-700 dark:text-red-300" },
  APPROVED: { label: "Approved", tone: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" },
  C_APPROVED: { label: "Client OK", tone: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" },
  SCHEDULED: { label: "Scheduled", tone: "bg-blue-500/15 text-blue-800 dark:text-blue-300" },
  POSTED: { label: "Posted", tone: "bg-blue-500/15 text-blue-800 dark:text-blue-300" },
  CANCELLED: { label: "Cancelled", tone: "bg-muted text-muted-foreground line-through" },
}

/** Format → the colour of its marker, so a month reads at a glance. Identity also shown as text. */
export const FORMAT_DOT: Record<string, string> = {
  CAROUSEL: "bg-violet-500",
  PHOTO: "bg-sky-500",
  REEL: "bg-rose-500",
  STORY: "bg-amber-500",
}
