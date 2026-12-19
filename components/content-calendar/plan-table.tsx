"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import toast from "react-hot-toast"
import { ExternalLink, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { PLAN_FORMATS, unresolvedBrackets } from "@/lib/content-calendar/schema"
import { STATUS_CHIP, api, dayOf, fmtDay, type PlanPost } from "./api"

type Field = "title" | "hook" | "visualDirection" | "contentOutline" | "referenceUrl"

/** A text cell that reads like the sheet and becomes a textarea on click; saves on blur. */
function TextCell({ value, label, editable, onSave, mono }: { value: string | null; label: string; editable: boolean; onSave: (v: string | null) => Promise<void>; mono?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(value ?? "")
  const [saving, setSaving] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!editing) setText(value ?? "")
  }, [value, editing])
  useEffect(() => {
    if (editing) {
      ref.current?.focus()
      ref.current?.setSelectionRange(ref.current.value.length, ref.current.value.length)
    }
  }, [editing])

  const commit = async () => {
    const next = text.trim() || null
    if (next === (value ?? null)) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      await onSave(next)
      setEditing(false)
    } catch {
      /* the caller showed the error; keep the text so nothing typed is lost */
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <div className="relative">
        <textarea
          ref={ref}
          value={text}
          aria-label={label}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setText(value ?? "")
              setEditing(false)
            }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void commit()
          }}
          rows={Math.min(10, Math.max(3, text.split("\n").length + 1))}
          className="w-full resize-y rounded-md border border-primary bg-background p-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {saving && <Loader2 className="absolute right-1.5 top-1.5 size-3.5 animate-spin text-muted-foreground" aria-label="Saving" />}
      </div>
    )
  }
  return (
    <button
      type="button"
      disabled={!editable}
      onClick={() => setEditing(true)}
      aria-label={editable ? `Edit ${label}` : label}
      className={cn(
        "block min-h-9 w-full whitespace-pre-wrap break-words rounded-md p-1.5 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        editable && "hover:bg-muted/60",
        !value && "text-muted-foreground/60",
        mono && "break-all",
      )}
    >
      {value || (editable ? "—" : "")}
    </button>
  )
}

/**
 * The plan as a table, column for column like the planning sheet. Every cell edits in
 * place. Changing what an approved post says sends it back for approval, so those rows
 * confirm first.
 */
export function PlanTable({
  projectId,
  posts,
  unscheduled,
  canEdit,
  onChanged,
}: {
  projectId: string
  posts: PlanPost[]
  unscheduled: PlanPost[]
  canEdit: boolean
  onChanged: () => void
}) {
  const save = async (post: PlanPost, changes: Record<string, unknown>) => {
    const content = Object.keys(changes).some((k) => k !== "date")
    if (content && ["APPROVED", "C_APPROVED", "SCHEDULED"].includes(post.status)) {
      if (!window.confirm(`“${post.title}” is ${STATUS_CHIP[post.status]?.label.toLowerCase()}. Changing it sends it back for approval. Continue?`)) {
        throw new Error("cancelled")
      }
    }
    try {
      await api(`/api/projects/${projectId}/content/calendar/posts/${post.id}`, { method: "PATCH", json: { ...changes, expectedVersion: post.version } })
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
      throw e
    }
  }

  const rows = [...posts, ...unscheduled]
  if (rows.length === 0) {
    return <p className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">Nothing planned in this month yet. Add a post or import your planning sheet.</p>
  }

  const editable = (p: PlanPost) => canEdit && !["POSTED", "CANCELLED"].includes(p.status)
  const field = (p: PlanPost, k: Field, label: string, mono = false) => (
    <TextCell value={p[k]} label={`${label} for ${p.title}`} editable={editable(p)} mono={mono} onSave={(v) => save(p, { [k]: k === "title" ? v ?? p.title : v })} />
  )

  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[1180px] border-collapse text-xs">
        <caption className="sr-only">Planned posts</caption>
        <thead className="sticky top-0 z-10 bg-muted/60 text-left text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
          <tr>
            <th scope="col" className="w-32 px-2 py-2 font-medium">Date</th>
            <th scope="col" className="w-28 px-2 py-2 font-medium">Format</th>
            <th scope="col" className="w-48 px-2 py-2 font-medium">Visual direction</th>
            <th scope="col" className="w-56 px-2 py-2 font-medium">Post title &amp; links</th>
            <th scope="col" className="w-56 px-2 py-2 font-medium">Hook (line 1)</th>
            <th scope="col" className="px-2 py-2 font-medium">Slide / content outline</th>
            <th scope="col" className="w-24 px-2 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => {
            const date = dayOf(p.scheduledAt)
            const status = STATUS_CHIP[p.status] ?? STATUS_CHIP.DRAFT
            const brackets = unresolvedBrackets(p.title, p.hook, p.contentOutline)
            const firstUnscheduled = i === posts.length && unscheduled.length > 0
            return (
              <tr key={p.id} className={cn("border-t border-border align-top", firstUnscheduled && "border-t-2 border-t-amber-500/50")}>
                <td className="px-2 py-1.5">
                  {firstUnscheduled && <span className="mb-1 block text-[10px] font-semibold uppercase text-amber-700 dark:text-amber-400">No date yet</span>}
                  <input
                    type="date"
                    value={date ?? ""}
                    disabled={!editable(p) || p.status === "SCHEDULED"}
                    aria-label={`Date for ${p.title}`}
                    title={p.status === "SCHEDULED" ? "Scheduled posts are rescheduled from the post page" : undefined}
                    onChange={(e) => void save(p, { date: e.target.value || null }).catch(() => {})}
                    className="h-8 w-full rounded-md border border-input bg-background px-1.5 text-xs disabled:opacity-70"
                  />
                  {date && <span className="mt-0.5 block text-[10px] text-muted-foreground">{fmtDay(date, { weekday: "short" })}</span>}
                </td>
                <td className="px-2 py-1.5">
                  <select
                    value={p.type}
                    disabled={!editable(p)}
                    aria-label={`Format for ${p.title}`}
                    onChange={(e) => void save(p, { type: e.target.value }).catch(() => {})}
                    className="h-8 w-full rounded-md border border-input bg-background px-1.5 text-xs disabled:opacity-70"
                  >
                    {!PLAN_FORMATS.some((f) => f.value === p.type) && <option value={p.type}>{p.type}</option>}
                    {PLAN_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                  </select>
                </td>
                <td className="px-1 py-1">{field(p, "visualDirection", "Visual direction")}</td>
                <td className="px-1 py-1">
                  {field(p, "title", "Title")}
                  {field(p, "referenceUrl", "Reference links", true)}
                </td>
                <td className="px-1 py-1">{field(p, "hook", "Hook")}</td>
                <td className="px-1 py-1">
                  {field(p, "contentOutline", "Outline")}
                  {brackets.length > 0 && <p className="px-1.5 text-[10px] text-amber-700 dark:text-amber-400">To verify: {brackets.join(", ")}</p>}
                </td>
                <td className="px-2 py-1.5">
                  <span className={cn("inline-block rounded px-1.5 py-0.5 text-[10px] font-medium", status.tone)}>{status.label}</span>
                  <Link href={`/dashboard/projects/posts/${p.id}`} className="mt-1.5 flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                    <ExternalLink className="size-3" aria-hidden="true" /> Open
                  </Link>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
