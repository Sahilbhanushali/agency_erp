"use client"

import { MailboxForm } from "./mailbox-form"
import { useEffect, useState } from "react"
import useSWR from "swr"
import toast from "react-hot-toast"
import { formatDistanceToNowStrict } from "date-fns"
import { AlertTriangle, CheckCircle2, MailPlus, RefreshCw, Search, Star, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { LoadError } from "@/components/load-error"
import { PaginationBar } from "@/components/pagination-bar"

/* eslint-disable @typescript-eslint/no-explicit-any -- payload from /api/settings/email/mailboxes */

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load mailboxes")
  return body
}

function MailboxDialog({ person, presets, onClose, onSaved }: { person: any | null; presets: Record<string, any>; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={!!person} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{person?.smtpDetails ? "Edit" : "Set up"} mailbox — {person?.name}</DialogTitle>
          <DialogDescription>Mail this person triggers (assignments, approvals) is sent from this mailbox. Saving tests the login straight away.</DialogDescription>
        </DialogHeader>
        {person && (
          <MailboxForm
            endpoint={`/api/settings/email/mailboxes/${person.id}`}
            existing={person.smtpDetails ?? null}
            defaultEmail={person.email}
            personName={person.name}
            presets={presets}
            onSaved={(verified) => {
              onSaved()
              if (verified) onClose()
            }}
            onCancel={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

export function MailboxesTab({ canEdit }: { canEdit: boolean }) {
  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [state, setState] = useState("all")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [editing, setEditing] = useState<any | null>(null)
  const [removing, setRemoving] = useState<any | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => setPage(1), [q, state, pageSize])
  const { data, error, isLoading, mutate } = useSWR(`/api/settings/email/mailboxes?page=${page}&pageSize=${pageSize}&state=${state}${q ? `&search=${encodeURIComponent(q)}` : ""}`, fetcher, { keepPreviousData: true })

  const act = async (label: string, url: string, method = "POST") => {
    setBusy(label)
    try {
      const res = await fetch(url, { method })
      const body = await res.json().catch(() => ({}))
      if (!res.ok || body.ok === false) toast.error(body.error ?? "That didn't work")
      else toast.success(label)
      mutate()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-1"><CardDescription className="text-xs">Organization mailbox (system mail & fallback)</CardDescription></CardHeader>
            <CardContent>
              {data.orgDefault ? (
                <p className="text-sm"><span className="font-medium">{data.orgDefault.username}</span>{!data.orgDefault.isVerified && <Badge variant="destructive" className="ml-2">Not working</Badge>}</p>
              ) : data.env.configured ? (
                <p className="text-sm"><span className="font-medium">{data.env.user}</span> <span className="text-xs text-muted-foreground">(from server environment)</span></p>
              ) : (
                <p className="text-sm text-destructive">None set — choose a working mailbox below as the default.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1"><CardDescription className="text-xs">People with a working mailbox</CardDescription></CardHeader>
            <CardContent><p className="text-2xl font-semibold tabular-nums">{data.summary.configured}<span className="text-sm font-normal text-muted-foreground"> of {data.summary.activeUsers}</span></p></CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1"><CardDescription className="text-xs">Mailboxes that fail to log in</CardDescription></CardHeader>
            <CardContent><p className={`text-2xl font-semibold tabular-nums ${data.summary.failing ? "text-destructive" : ""}`}>{data.summary.failing}</p></CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="space-y-3 pb-3">
          <div>
            <CardTitle className="text-sm">Employee mailboxes</CardTitle>
            <CardDescription className="text-xs">Each person&apos;s own mailbox (e.g. their Hostinger address). Mail they trigger is sent as them; without one it goes from the organization mailbox.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people" aria-label="Search people" className="h-9 pl-8" />
            </div>
            <Select value={state} onValueChange={setState}>
              <SelectTrigger aria-label="Filter by mailbox state" className="h-9 w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Everyone</SelectItem>
                <SelectItem value="missing">No mailbox yet</SelectItem>
                <SelectItem value="configured">Working</SelectItem>
                <SelectItem value="failing">Login failing</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 p-0 pb-3">
          {error && !data ? (
            <div className="px-4"><LoadError what="mailboxes" error={error} onRetry={() => mutate()} /></div>
          ) : !data ? (
            <div className="space-y-2 px-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : data.items.length === 0 ? (
            <p className="mx-4 rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No one matches.</p>
          ) : (
            <div className={isLoading ? "opacity-60" : ""}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Person</TableHead>
                    <TableHead className="text-xs">Mailbox</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-right text-xs">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((u: any) => {
                    const m = u.smtpDetails
                    return (
                      <TableRow key={u.id}>
                        <TableCell>
                          <span className="block text-sm font-medium">{u.name}</span>
                          <span className="block text-xs text-muted-foreground">{[u.designation, u.role?.name].filter(Boolean).join(" · ") || u.email}</span>
                        </TableCell>
                        <TableCell className="text-sm">
                          {m ? (
                            <>
                              <span className="block">{m.username}</span>
                              <span className="block text-xs text-muted-foreground">{m.host}:{m.port}{m.isOrgDefault && " · organization default"}</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">Not set up</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {!m ? (
                            <Badge variant="neutral">Uses organization mailbox</Badge>
                          ) : !m.isActive ? (
                            <Badge variant="neutral">Turned off</Badge>
                          ) : m.isVerified ? (
                            <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="size-3.5" aria-hidden="true" /> Working
                              {m.lastVerifiedAt && <span className="text-muted-foreground"> · checked {formatDistanceToNowStrict(new Date(m.lastVerifiedAt), { addSuffix: true })}</span>}
                            </span>
                          ) : (
                            <span className="block max-w-xs text-xs text-destructive" title={m.lastError ?? ""}>
                              <AlertTriangle className="mr-1 inline size-3.5" aria-hidden="true" />Login failing{m.lastError ? `: ${m.lastError.slice(0, 80)}` : ""}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {canEdit && (
                            <div className="flex flex-wrap justify-end gap-1">
                              <Button size="sm" variant={m ? "outline" : "default"} onClick={() => setEditing(u)}>
                                <MailPlus aria-hidden="true" /> {m ? "Edit" : "Set up"}
                              </Button>
                              {m && (
                                <Button size="icon-sm" variant="ghost" aria-label={`Test ${u.name}'s mailbox login`} title="Test the login again" loading={busy === `verify-${u.id}`} onClick={() => act(`verify-${u.id}`, `/api/settings/email/mailboxes/${u.id}/verify`)}>
                                  <RefreshCw aria-hidden="true" />
                                </Button>
                              )}
                              {m && !m.isOrgDefault && m.isVerified && m.isActive && (
                                <Button size="icon-sm" variant="ghost" aria-label={`Make ${u.name}'s mailbox the organization default`} title="Make the organization default" onClick={() => act(`Default sender set to ${m.username}`, `/api/settings/email/mailboxes/${u.id}/default`)}>
                                  <Star aria-hidden="true" />
                                </Button>
                              )}
                              {m && (
                                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${u.name}'s mailbox`} title="Remove mailbox" onClick={() => setRemoving(u)}>
                                  <Trash2 className="text-destructive" aria-hidden="true" />
                                </Button>
                              )}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
          {data && data.total > 0 && (
            <div className="px-4">
              <PaginationBar info={{ page, pageSize, total: data.total, totalPages: data.totalPages }} isLoading={isLoading} label="people" onPageChange={setPage} onPageSizeChange={setPageSize} />
            </div>
          )}
        </CardContent>
      </Card>

      {data && <MailboxDialog person={editing} presets={data.presets} onClose={() => setEditing(null)} onSaved={() => mutate()} />}
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}&apos;s mailbox?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.smtpDetails?.username} will no longer send mail. Their mail goes from the organization mailbox instead.
              {removing?.smtpDetails?.isOrgDefault && " This is the organization default — choose another default afterwards."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { const u = removing; setRemoving(null); act(`Removed ${u.smtpDetails.username}`, `/api/settings/email/mailboxes/${u.id}`, "DELETE") }}>
              Remove mailbox
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
