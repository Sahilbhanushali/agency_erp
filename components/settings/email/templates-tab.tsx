"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import useSWR from "swr"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import toast from "react-hot-toast"
import { formatDistanceToNowStrict } from "date-fns"
import { RotateCcw, Send } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Skeleton } from "@/components/ui/skeleton"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { LoadError } from "@/components/load-error"
import { cn } from "@/lib/utils"
import { exampleVars, misplacedBlocks, renderEmail, unknownVariables } from "@/lib/mail/render"
import type { TemplateDef } from "@/lib/mail/templates"

type Row = TemplateDef & {
  saved: { subject: string; body: string; enabled: boolean; updatedAt: string; updatedBy: { name: string } | null } | null
  stats: { status: string; count: number; last: string | null }[]
}

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load templates")
  return body as { templates: Row[] }
}

const schema = z.object({
  subject: z.string().trim().min(1, "Give the email a subject").max(200, "Keep the subject under 200 characters"),
  body: z.string().trim().min(1, "The message can't be empty").max(10_000),
  enabled: z.boolean(),
})
type Values = z.infer<typeof schema>

const ORG = process.env.NEXT_PUBLIC_APP_NAME || "itsmeDezino"

function Editor({ row, canEdit, onSaved }: { row: Row; canEdit: boolean; onSaved: () => void }) {
  const form = useForm<Values>({ resolver: zodResolver(schema) })
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)
  const [testing, setTesting] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  useEffect(() => {
    form.reset({ subject: row.saved?.subject ?? row.subject, body: row.saved?.body ?? row.body, enabled: row.saved?.enabled ?? true })
  }, [row, form])
  const subject = form.watch("subject") ?? ""
  const body = form.watch("body") ?? ""
  const problems = [...unknownVariables(row, subject, body).map((v) => `{{${v}}} isn't available in this email`), ...misplacedBlocks(row, body).map((v) => `{{${v}}} must be on a line of its own`)]
  const preview = useMemo(() => renderEmail(row, { subject, body }, exampleVars(row), { organizationName: ORG }), [row, subject, body])
  const insert = (name: string) => {
    const el = bodyRef.current
    const token = `{{${name}}}`
    if (!el) return form.setValue("body", body + token, { shouldDirty: true })
    const start = el.selectionStart ?? body.length
    const next = body.slice(0, start) + token + body.slice(el.selectionEnd ?? start)
    form.setValue("body", next, { shouldDirty: true })
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + token.length, start + token.length)
    })
  }
  const save = form.handleSubmit(async (v) => {
    if (problems.length) return toast.error(problems[0])
    const res = await fetch(`/api/settings/email/templates/${row.key}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(out.error ?? "Could not save")
    toast.success("Email saved")
    onSaved()
  })
  const test = async () => {
    if (problems.length) return toast.error(problems[0])
    setTesting(true)
    try {
      const res = await fetch(`/api/settings/email/templates/${row.key}/test`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, body }) })
      const out = await res.json().catch(() => ({}))
      if (res.ok) toast.success(`Test sent to ${out.to}`)
      else toast.error(out.error ?? "Test not sent", { duration: 8000 })
    } finally {
      setTesting(false)
    }
  }
  const reset = async () => {
    const res = await fetch(`/api/settings/email/templates/${row.key}`, { method: "DELETE" })
    if (res.ok) {
      toast.success("Back to the default wording")
      onSaved()
    } else toast.error("Could not reset")
  }
  const err = form.formState.errors
  const sent = row.stats.find((s) => s.status === "SENT")
  const failed = row.stats.find((s) => s.status === "FAILED")

  return (
    <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm">{row.name}</CardTitle>
              <CardDescription className="text-xs">{row.when}</CardDescription>
            </div>
            {row.saved ? <Badge variant="info">Edited</Badge> : <Badge variant="neutral">Default wording</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">
            {sent ? `Sent ${sent.count}× · last ${formatDistanceToNowStrict(new Date(sent.last!), { addSuffix: true })}` : "Not sent yet"}
            {failed && <span className="text-destructive"> · {failed.count} failed</span>}
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="space-y-4" noValidate>
            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <Label htmlFor={`tpl-enabled-${row.key}`} className="font-normal">Send this email</Label>
                <p className="text-xs text-muted-foreground">Turn off to stop it everywhere (in-app notifications still appear).</p>
              </div>
              <Switch id={`tpl-enabled-${row.key}`} checked={form.watch("enabled") ?? true} onCheckedChange={(c) => form.setValue("enabled", c, { shouldDirty: true })} disabled={!canEdit} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`tpl-subject-${row.key}`}>Subject</Label>
              <Input id={`tpl-subject-${row.key}`} disabled={!canEdit} aria-invalid={!!err.subject} {...form.register("subject")} />
              {err.subject && <p role="alert" className="text-xs text-destructive">{err.subject.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`tpl-body-${row.key}`}>Message</Label>
              <Textarea
                id={`tpl-body-${row.key}`}
                rows={10}
                disabled={!canEdit}
                className="font-mono text-xs leading-relaxed"
                aria-invalid={!!err.body || problems.length > 0}
                aria-describedby={`tpl-help-${row.key}`}
                {...form.register("body")}
                ref={(el) => {
                  form.register("body").ref(el)
                  bodyRef.current = el
                }}
              />
              <p id={`tpl-help-${row.key}`} className="text-xs text-muted-foreground">Blank line = new paragraph · **text** = bold · values are inserted with {"{{name}}"}. The button below the message is added automatically.</p>
              {err.body && <p role="alert" className="text-xs text-destructive">{err.body.message}</p>}
              {problems.map((p) => <p key={p} role="alert" className="text-xs text-destructive">{p}</p>)}
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium">Insert a value</p>
              <div className="flex flex-wrap gap-1.5">
                {row.vars.map((v) => (
                  <button key={v.name} type="button" disabled={!canEdit} onClick={() => insert(v.name)} title={`${v.description} — e.g. ${v.block ? "a table" : v.example}`} className="min-h-8 rounded-md border border-border bg-muted/40 px-2 font-mono text-[11px] hover:bg-muted disabled:opacity-50">
                    {`{{${v.name}}}`}
                  </button>
                ))}
              </div>
            </div>
            {canEdit && (
              <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                <Button type="submit" loading={form.formState.isSubmitting} disabled={problems.length > 0}>Save</Button>
                <Button type="button" variant="outline" onClick={test} loading={testing} disabled={problems.length > 0}><Send aria-hidden="true" /> Send me a test</Button>
                {row.saved && <Button type="button" variant="ghost" onClick={() => setConfirmReset(true)}><RotateCcw aria-hidden="true" /> Reset to default</Button>}
              </div>
            )}
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Preview</CardTitle>
          <CardDescription className="truncate text-xs">Subject: <span className="text-foreground">{preview.subject}</span></CardDescription>
        </CardHeader>
        <CardContent>
          <iframe title={`Preview of ${row.name}`} srcDoc={preview.html} sandbox="" className="h-[520px] w-full rounded-lg border border-border bg-white" />
          <p className="mt-2 text-xs text-muted-foreground">Shown with example values. Real emails use the recipient&apos;s own details.</p>
        </CardContent>
      </Card>
      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset “{row.name}” to the default wording?</AlertDialogTitle>
            <AlertDialogDescription>Your edited subject and message for this email are discarded.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my edits</AlertDialogCancel>
            <AlertDialogAction onClick={reset}>Reset</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export function TemplatesTab({ canEdit }: { canEdit: boolean }) {
  const { data, error, mutate } = useSWR("/api/settings/email/templates", fetcher)
  const [selected, setSelected] = useState<string | null>(null)
  if (error && !data) return <LoadError what="email templates" error={error} onRetry={() => mutate()} />
  if (!data) return <div className="grid gap-4 lg:grid-cols-[260px_1fr]"><Skeleton className="h-96" /><Skeleton className="h-96" /></div>
  const current = data.templates.find((t) => t.key === selected) ?? data.templates[0]
  const categories = [...new Set(data.templates.map((t) => t.category))]
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr] [&>*]:min-w-0">
      <nav aria-label="Emails" className="space-y-4 rounded-xl border border-border/70 bg-card p-2 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto">
        {categories.map((c) => (
          <div key={c}>
            <h3 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{c}</h3>
            <ul>
              {data.templates.filter((t) => t.category === c).map((t) => (
                <li key={t.key}>
                  <button
                    type="button"
                    onClick={() => setSelected(t.key)}
                    aria-current={current.key === t.key ? "true" : undefined}
                    className={cn("flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm", current.key === t.key ? "bg-accent font-medium text-accent-foreground" : "hover:bg-muted")}
                  >
                    <span className="truncate">{t.name}</span>
                    {t.saved && !t.saved.enabled ? <Badge variant="neutral" className="shrink-0">Off</Badge> : t.saved ? <span className="size-1.5 shrink-0 rounded-full bg-blue-500" title="Edited" aria-label="Edited" /> : null}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <Editor key={current.key} row={current} canEdit={canEdit} onSaved={() => mutate()} />
    </div>
  )
}
