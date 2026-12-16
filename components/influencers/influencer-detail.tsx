"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import useSWR from "swr"
import toast from "react-hot-toast"
import { format } from "date-fns"
import { AlertCircle, ArrowLeft, CalendarDays, Instagram, Lock, Mail, MoreHorizontal, Pencil, Phone, Plus, Trash2, Users } from "lucide-react"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useCan } from "@/hooks/use-can"
import { useBreadcrumbTitle } from "@/lib/route-labels"
import { badgeVariant, toneClasses } from "@/lib/ui/status-tone"
import { CollaborationDialog, type Collaboration } from "./collaboration-dialog"
import { InfluencerFormDialog } from "./influencer-form-dialog"
import {
  COLLAB_LABEL, COLLAB_TONE, FIT_LABEL, FIT_TONE, formatFollowers, formatInr, type InfluencerListItem, STATUS_LABEL, STATUS_ORDER, STATUS_TONE,
} from "./labels"

type Detail = InfluencerListItem & {
  notes: string | null
  createdAt: string
  createdBy: { id: number; name: string } | null
  collaborations: Collaboration[]
}

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(body.error ?? "Could not load the influencer"), { status: res.status })
  return body as { influencer: Detail; canReveal: boolean }
}

export function InfluencerDetail({ id }: { id: string }) {
  const router = useRouter()
  const { can, ready } = useCan()
  const { data, error, isLoading, mutate } = useSWR(`/api/influencers/${id}`, fetcher)
  useBreadcrumbTitle(id, data?.influencer.name)
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [collab, setCollab] = useState<Collaboration | "new" | null>(null)
  const [removeCollab, setRemoveCollab] = useState<Collaboration | null>(null)

  const canUpdate = ready && can("influencers", "update")
  const canDelete = ready && can("influencers", "delete")

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading influencer">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-64" /><Skeleton className="h-64 lg:col-span-2" /></div>
      </div>
    )
  }
  if (error || !data) {
    const status = (error as { status?: number } | undefined)?.status
    return (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-10 text-center">
        <AlertCircle className="size-8 text-destructive" aria-hidden="true" />
        <p className="font-medium">{status === 404 ? "This influencer isn't in the directory any more." : (error?.message ?? "Could not load the influencer")}</p>
        <div className="flex gap-2">
          <Button variant="outline" asChild><Link href="/dashboard/influencers">All influencers</Link></Button>
          {status !== 404 && <Button onClick={() => mutate()}>Try again</Button>}
        </div>
      </div>
    )
  }

  const { influencer: inf, canReveal } = data

  const patch = async (body: Record<string, unknown>, done: string) => {
    const res = await fetch(`/api/influencers/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    const result = await res.json().catch(() => ({}))
    if (!res.ok) toast.error(result.error ?? "Could not save")
    else toast.success(done)
    void mutate()
  }

  const remove = async () => {
    const res = await fetch(`/api/influencers/${id}`, { method: "DELETE" })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(body.error ?? "Could not delete")
    toast.success(`${inf.name} deleted`)
    router.push("/dashboard/influencers")
  }

  const deleteCollab = async (c: Collaboration) => {
    const res = await fetch(`/api/influencers/${id}/collaborations/${c.id}`, { method: "DELETE" })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) toast.error(body.error ?? "Could not delete")
    else toast.success("Collaboration removed")
    void mutate()
  }

  const totalFees = inf.collaborations.filter((c) => c.status !== "CANCELLED" && c.fee).reduce((s, c) => s + Number(c.fee), 0)

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-2">
          <Button variant="ghost" size="icon" asChild className="size-11 shrink-0">
            <Link href="/dashboard/influencers" aria-label="Back to all influencers"><ArrowLeft className="size-4" aria-hidden="true" /></Link>
          </Button>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold sm:text-2xl">{inf.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {inf.handle && (
                <a href={inf.instagramUrl ?? `https://www.instagram.com/${inf.handle}/`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                  <Instagram className="size-4" aria-hidden="true" />@{inf.handle}<span className="sr-only"> (opens Instagram)</span>
                </a>
              )}
              <span className="inline-flex items-center gap-1"><Users className="size-4" aria-hidden="true" />{formatFollowers(inf.followers)} followers</span>
              {inf.realEstateFit && <Badge variant={badgeVariant(FIT_TONE[inf.realEstateFit])}>{FIT_LABEL[inf.realEstateFit]} for real estate</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canUpdate ? (
            <Select value={inf.status} onValueChange={(v) => void patch({ status: v }, `Status: ${STATUS_LABEL[v]}`)}>
              <SelectTrigger className={`h-10 w-[170px] ${toneClasses[STATUS_TONE[inf.status]]}`} aria-label="Outreach status"><SelectValue /></SelectTrigger>
              <SelectContent>{STATUS_ORDER.map((s) => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}</SelectContent>
            </Select>
          ) : (
            <Badge variant={badgeVariant(STATUS_TONE[inf.status])}>{STATUS_LABEL[inf.status]}</Badge>
          )}
          {canUpdate && <Button variant="outline" onClick={() => setEditing(true)} className="min-h-10 gap-1.5"><Pencil className="size-4" aria-hidden="true" /> Edit</Button>}
          {canDelete && (
            <Button variant="outline" onClick={() => setConfirmDelete(true)} className="min-h-10 gap-1.5 text-destructive hover:text-destructive">
              <Trash2 className="size-4" aria-hidden="true" /> Delete
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="space-y-4 rounded-xl border border-border bg-card p-4" aria-labelledby="inf-profile">
          <h2 id="inf-profile" className="text-sm font-semibold">Profile</h2>
          <dl className="space-y-3 text-sm">
            <Row label="Location">{inf.location ?? "—"}</Row>
            <Row label="Niche">{inf.niches ?? "—"}</Row>
            <Row label="Rate">{inf.rateNote ?? "—"}</Row>
            <Row label="Contact">
              {canReveal ? (
                inf.phone || inf.email ? (
                  <span className="flex flex-col gap-1">
                    {inf.phone && <a href={`tel:${inf.phone}`} className="inline-flex items-center gap-1.5 hover:underline"><Phone className="size-3.5" aria-hidden="true" />{inf.phone}</a>}
                    {inf.email && <a href={`mailto:${inf.email}`} className="inline-flex items-center gap-1.5 break-all hover:underline"><Mail className="size-3.5" aria-hidden="true" />{inf.email}</a>}
                  </span>
                ) : "—"
              ) : inf.hasPhone || inf.hasEmail ? (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Lock className="size-3.5" aria-hidden="true" /> On file — ask someone with access</span>
              ) : "—"}
            </Row>
            <Row label="Added">{format(new Date(inf.createdAt), "d MMM yyyy")}{inf.createdBy ? ` by ${inf.createdBy.name}` : ""}</Row>
          </dl>
          <div>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">Notes</h3>
            {inf.notes ? <p className="whitespace-pre-wrap break-words text-sm">{inf.notes}</p> : <p className="text-sm text-muted-foreground">No notes yet.</p>}
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-card p-4 lg:col-span-2" aria-labelledby="inf-collabs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="inf-collabs" className="text-sm font-semibold">Collaborations</h2>
              <p className="text-xs text-muted-foreground">
                {inf.collaborations.length} total{totalFees ? ` · ${formatInr(totalFees)} in fees (excluding cancelled)` : ""}
              </p>
            </div>
            {canUpdate && <Button size="sm" onClick={() => setCollab("new")} className="min-h-9 gap-1.5"><Plus className="size-4" aria-hidden="true" /> Add collaboration</Button>}
          </div>
          {inf.collaborations.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No collaborations yet. {canUpdate ? "Record one when you book this creator for a client's campaign — it links to the campaign and post." : ""}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {inf.collaborations.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{c.title}</p>
                      <Badge variant={badgeVariant(COLLAB_TONE[c.status])}>{COLLAB_LABEL[c.status]}</Badge>
                    </div>
                    <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      {c.client && <span>{c.client.name}</span>}
                      {c.project && <Link href={`/dashboard/projects/${c.project.id}`} className="hover:underline">Campaign: {c.project.name}</Link>}
                      {c.post && <Link href={`/dashboard/projects/posts/${c.post.id}`} className="hover:underline">Post: {c.post.title}</Link>}
                      {c.fee && <span>{formatInr(c.fee)}</span>}
                      {c.dueDate && <span className="inline-flex items-center gap-1"><CalendarDays className="size-3" aria-hidden="true" />Due {format(new Date(c.dueDate), "d MMM yyyy")}</span>}
                    </p>
                    {c.deliverables && <p className="whitespace-pre-wrap text-sm">{c.deliverables}</p>}
                    {c.notes && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{c.notes}</p>}
                  </div>
                  {canUpdate && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-9 shrink-0" aria-label={`Actions for ${c.title}`}><MoreHorizontal className="size-4" aria-hidden="true" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setCollab(c)}><Pencil className="mr-2 size-4" aria-hidden="true" /> Edit</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setRemoveCollab(c)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 size-4" aria-hidden="true" /> Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <InfluencerFormDialog open={editing} onOpenChange={setEditing} influencer={inf} canReveal={canReveal} onSaved={() => void mutate()} />
      <CollaborationDialog
        influencerId={id}
        collaboration={collab === "new" ? null : collab}
        open={collab !== null}
        onOpenChange={(o) => !o && setCollab(null)}
        onSaved={() => void mutate()}
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {inf.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes them from the directory along with {inf.collaborations.length} collaboration record{inf.collaborations.length === 1 ? "" : "s"}. Campaigns and posts are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => void remove()}>Delete influencer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removeCollab} onOpenChange={(o) => !o && setRemoveCollab(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{removeCollab?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>The collaboration record is removed. The campaign and post it links to are not affected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { const c = removeCollab; setRemoveCollab(null); if (c) void deleteCollab(c) }}
            >
              Delete collaboration
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_1fr] gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}
