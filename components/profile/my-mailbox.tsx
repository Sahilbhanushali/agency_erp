"use client"

import { useState } from "react"
import useSWR from "swr"
import toast from "react-hot-toast"
import { formatDistanceToNowStrict } from "date-fns"
import { AlertTriangle, CheckCircle2, Mail, RefreshCw, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { LoadError } from "@/components/load-error"
import { MailboxForm } from "@/components/settings/email/mailbox-form"

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load your mailbox")
  return body
}

/**
 * Profile → Mailbox: each person connects their own mailbox (e.g. Hostinger), so mail
 * they trigger is sent as them — without an admin ever handling their password.
 */
export function MyMailbox() {
  const { data, error, mutate } = useSWR("/api/me/mailbox", fetcher)
  const [checking, setChecking] = useState(false)
  const [removing, setRemoving] = useState(false)
  if (error && !data) return <LoadError what="your mailbox" error={error} onRetry={() => mutate()} />
  if (!data) return <Skeleton className="h-96 w-full rounded-xl" />
  const m = data.mailbox
  const recheck = async () => {
    setChecking(true)
    try {
      const res = await fetch("/api/me/mailbox/verify", { method: "POST" })
      const body = await res.json().catch(() => ({}))
      if (body.ok) toast.success("Login works")
      else toast.error(body.error ?? "The mail server refused the login")
      mutate()
    } finally {
      setChecking(false)
    }
  }
  const remove = async () => {
    const res = await fetch("/api/me/mailbox", { method: "DELETE" })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(body.error ?? "Could not remove it")
    toast.success("Mailbox removed — your mail now goes from the organization mailbox")
    mutate()
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><Mail className="size-5" aria-hidden="true" /> My mailbox</CardTitle>
        <CardDescription>
          Emails you cause — assigning a task, approving a post, a comment — are sent from this mailbox, so replies come back to you. Without one they are sent from the organization&apos;s mailbox.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {m && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div className="text-sm">
              <p className="font-medium">{m.username}</p>
              {m.isVerified && m.isActive ? (
                <p className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" /> Working{m.lastVerifiedAt ? ` · checked ${formatDistanceToNowStrict(new Date(m.lastVerifiedAt), { addSuffix: true })}` : ""}
                </p>
              ) : !m.isActive ? (
                <p className="text-xs text-muted-foreground">Turned off — your mail goes from the organization mailbox</p>
              ) : (
                <p className="flex items-start gap-1 text-xs text-destructive"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> Login failing{m.lastError ? `: ${m.lastError}` : ""}</p>
              )}
              {m.isOrgDefault && <p className="text-xs text-muted-foreground">This is also the organization&apos;s default mailbox.</p>}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={recheck} loading={checking}><RefreshCw aria-hidden="true" /> Test login</Button>
              {!m.isOrgDefault && (
                <Button size="sm" variant="ghost" onClick={() => setRemoving(true)}><Trash2 className="text-destructive" aria-hidden="true" /> Remove</Button>
              )}
            </div>
          </div>
        )}
        <div className="max-w-xl">
          <MailboxForm endpoint="/api/me/mailbox" existing={m} defaultEmail={data.me?.email} personName={data.me?.name} presets={data.presets} onSaved={() => mutate()} />
        </div>
        <p className="text-xs text-muted-foreground">
          Using Hostinger? Choose <strong>Hostinger</strong>, enter your full address and the mailbox password you use for webmail. Your administrator&apos;s setup guide is in <code>docs/email/hostinger-setup.md</code>.
        </p>
      </CardContent>
      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove your mailbox?</AlertDialogTitle>
            <AlertDialogDescription>{m?.username} will stop sending your mail; it will be sent from the organization mailbox instead.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={remove}>Remove mailbox</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
