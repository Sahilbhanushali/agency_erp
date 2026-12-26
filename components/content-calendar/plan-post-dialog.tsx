"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import toast from "react-hot-toast"
import { ExternalLink, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PLAN_FORMATS, unresolvedBrackets, type PlanFormat } from "@/lib/content-calendar/schema"
import { api, dayOf, type PlanPost } from "./api"

export interface PlanDraft {
  /** Set when editing an existing post. */
  post?: PlanPost
  date?: string | null
  /** Scheduling a parked idea onto a day. */
  idea?: { id: string; title: string; hook: string | null; outline: string | null; format: PlanFormat | null }
}

const EMPTY = { title: "", type: "CAROUSEL" as PlanFormat, date: "", hook: "", visualDirection: "", contentOutline: "", referenceUrl: "" }

/**
 * Add or edit one planned post: the same fields as a row of the planning sheet. Saving an
 * edit to an approved post sends it back for approval (the server says so), so the dialog
 * warns before that happens.
 */
export function PlanPostDialog({
  projectId,
  draft,
  canEdit,
  onClose,
  onSaved,
}: {
  projectId: string
  draft: PlanDraft | null
  canEdit: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const post = draft?.post

  useEffect(() => {
    if (!draft) return
    setErrors({})
    if (draft.post) {
      const p = draft.post
      setForm({
        title: p.title,
        type: (PLAN_FORMATS.some((f) => f.value === p.type) ? p.type : "PHOTO") as PlanFormat,
        date: dayOf(p.scheduledAt) ?? "",
        hook: p.hook ?? "",
        visualDirection: p.visualDirection ?? "",
        contentOutline: p.contentOutline ?? "",
        referenceUrl: p.referenceUrl ?? "",
      })
    } else {
      setForm({
        ...EMPTY,
        date: draft.date ?? "",
        title: draft.idea?.title ?? "",
        hook: draft.idea?.hook ?? "",
        contentOutline: draft.idea?.outline ?? "",
        type: draft.idea?.format ?? "CAROUSEL",
      })
    }
  }, [draft])

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const approved = post && ["APPROVED", "C_APPROVED"].includes(post.status)
  const frozen = post && ["POSTED", "CANCELLED"].includes(post.status)
  const readOnly = !canEdit || !!frozen
  const brackets = unresolvedBrackets(form.title, form.hook, form.contentOutline)

  const save = async () => {
    if (!form.title.trim()) {
      setErrors({ title: "Give the post a title" })
      return
    }
    setSaving(true)
    setErrors({})
    const plan = {
      title: form.title.trim(),
      type: form.type,
      hook: form.hook.trim() || null,
      visualDirection: form.visualDirection.trim() || null,
      contentOutline: form.contentOutline.trim() || null,
      referenceUrl: form.referenceUrl.trim() || null,
    }
    try {
      if (post) {
        // Send only what changed, so a date move alone never resets an approval.
        const before: Record<string, unknown> = {
          title: post.title, type: post.type, hook: post.hook, visualDirection: post.visualDirection,
          contentOutline: post.contentOutline, referenceUrl: post.referenceUrl,
        }
        const changes: Record<string, unknown> = Object.fromEntries(Object.entries(plan).filter(([k, v]) => v !== before[k]))
        const date = form.date || null
        if (date !== dayOf(post.scheduledAt)) changes.date = date
        if (Object.keys(changes).length === 0) {
          onClose()
          return
        }
        await api(`/api/projects/${projectId}/content/calendar/posts/${post.id}`, { method: "PATCH", json: { ...changes, expectedVersion: post.version } })
        toast.success("Saved")
      } else {
        await api(`/api/projects/${projectId}/content/calendar`, { json: { ...plan, date: form.date || null, ...(draft?.idea ? { ideaId: draft.idea.id } : {}) } })
        toast.success(draft?.idea ? "Idea scheduled as a draft post" : "Post added to the calendar")
      }
      onSaved()
      onClose()
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not save"
      if (/title/i.test(message)) setErrors({ title: message })
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!draft} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{post ? (readOnly ? "Planned post" : "Edit planned post") : draft?.idea ? "Schedule idea" : "Plan a post"}</DialogTitle>
          <DialogDescription>
            {post
              ? frozen
                ? "This post is published or cancelled, so its plan can no longer change."
                : "The plan the designer and writer work from."
              : "Added as a draft. It goes through design and approval like any post."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[1fr_10rem_11rem]">
          <div className="space-y-1.5 sm:col-span-1">
            <Label htmlFor="plan-title">Post title</Label>
            <Input id="plan-title" value={form.title} onChange={set("title")} readOnly={readOnly} maxLength={191} aria-invalid={!!errors.title} aria-describedby={errors.title ? "plan-title-error" : undefined} />
            {errors.title && <p id="plan-title-error" className="text-xs text-destructive">{errors.title}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plan-format">Format</Label>
            <select
              id="plan-format"
              value={form.type}
              onChange={set("type")}
              disabled={readOnly}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              {PLAN_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plan-date">Date</Label>
            <Input id="plan-date" type="date" value={form.date} onChange={set("date")} readOnly={readOnly || post?.status === "SCHEDULED"} title={post?.status === "SCHEDULED" ? "Scheduled posts are rescheduled from the post page" : undefined} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="plan-hook">Hook <span className="font-normal text-muted-foreground">— line 1, what stops the scroll</span></Label>
          <Textarea id="plan-hook" value={form.hook} onChange={set("hook")} readOnly={readOnly} rows={2} maxLength={2000} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="plan-visual">Visual direction</Label>
          <Textarea id="plan-visual" value={form.visualDirection} onChange={set("visualDirection")} readOnly={readOnly} rows={2} maxLength={2000} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="plan-outline">Slide / content outline</Label>
          <Textarea id="plan-outline" value={form.contentOutline} onChange={set("contentOutline")} readOnly={readOnly} rows={5} maxLength={8000} placeholder="1 Hook | 2 … | 3 … | Last slide: CTA" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="plan-links">Reference links <span className="font-normal text-muted-foreground">— one per line</span></Label>
          <Textarea id="plan-links" value={form.referenceUrl} onChange={set("referenceUrl")} readOnly={readOnly} rows={2} maxLength={4000} />
        </div>

        {brackets.length > 0 && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200" role="note">
            Still to verify before posting: {brackets.join(", ")}
          </p>
        )}
        {approved && !readOnly && (
          <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground" role="note">
            This post is approved. Changing its title, format or content sends it back for approval; moving the date does not.
          </p>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {post ? (
            <Button asChild variant="ghost" size="sm">
              <Link href={`/dashboard/projects/posts/${post.id}`}><ExternalLink className="mr-1.5 size-3.5" aria-hidden="true" /> Open post</Link>
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>{readOnly ? "Close" : "Cancel"}</Button>
            {!readOnly && (
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />}
                {post ? "Save" : draft?.idea ? "Schedule" : "Add post"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
