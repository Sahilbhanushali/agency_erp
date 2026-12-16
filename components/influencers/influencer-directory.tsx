"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import toast from "react-hot-toast"
import { AlertCircle, Instagram, Lock, Mail, Megaphone, Phone, Plus, Search, Upload, X } from "lucide-react"
import { PaginationBar } from "@/components/pagination-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PageHeader } from "@/components/ui/page-header"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useCan } from "@/hooks/use-can"
import { badgeVariant, toneClasses } from "@/lib/ui/status-tone"
import { ImportInfluencersDialog } from "./import-dialog"
import { InfluencerFormDialog } from "./influencer-form-dialog"
import {
  FIT_LABEL, FIT_TONE, formatFollowers, type InfluencerListItem, REACH_OPTIONS, STATUS_LABEL, STATUS_ORDER, STATUS_TONE,
} from "./labels"

type ListResponse = {
  items: InfluencerListItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  statusCounts: Record<string, number>
  canReveal: boolean
}

const ALL = "__all__"

const fetcher = async (url: string): Promise<ListResponse> => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load influencers")
  return body
}

/** The influencer directory: pipeline chips, filters, a paged table and import. */
export function InfluencerDirectory() {
  const { can, ready } = useCan()
  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [status, setStatus] = useState<string>(ALL)
  const [reach, setReach] = useState<string>(ALL)
  const [fit, setFit] = useState<string>(ALL)
  const [sort, setSort] = useState("followers")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [search])

  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), sort })
  if (q) params.set("q", q)
  if (status !== ALL) params.set("status", status)
  if (reach !== ALL) params.set("reach", reach)
  if (fit !== ALL) params.set("fit", fit)
  const { data, error, isLoading, mutate } = useSWR(`/api/influencers?${params}`, fetcher, { keepPreviousData: true })

  const filtered = !!q || status !== ALL || reach !== ALL || fit !== ALL
  const allCount = Object.values(data?.statusCounts ?? {}).reduce((a, b) => a + b, 0)
  const setFilter = (fn: () => void) => {
    fn()
    setPage(1)
  }
  const clear = () => setFilter(() => {
    setSearch("")
    setQ("")
    setStatus(ALL)
    setReach(ALL)
    setFit(ALL)
  })

  const canCreate = ready && can("influencers", "create")
  const canUpdate = ready && can("influencers", "update")

  const changeStatus = async (item: InfluencerListItem, next: string) => {
    const res = await fetch(`/api/influencers/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: next }) })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) toast.error(body.error ?? "Could not change the status")
    else toast.success(`${item.name}: ${STATUS_LABEL[next]}`)
    void mutate()
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Influencers"
        description="Creators the agency can work with — reach, niche, outreach status and every collaboration with a client."
        badge={data ? <Badge variant="neutral">{allCount}</Badge> : null}
      >
        {canCreate && (
          <>
            <Button variant="outline" onClick={() => setImporting(true)} className="min-h-10 gap-1.5">
              <Upload className="size-4" aria-hidden="true" /> Import sheet
            </Button>
            <Button onClick={() => setAdding(true)} className="min-h-10 gap-1.5">
              <Plus className="size-4" aria-hidden="true" /> Add influencer
            </Button>
          </>
        )}
      </PageHeader>

      {/* Pipeline: one chip per outreach status, with counts for the other filters. */}
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter by outreach status">
        {[ALL, ...STATUS_ORDER].map((s) => {
          const active = status === s
          const count = s === ALL ? allCount : (data?.statusCounts[s] ?? 0)
          return (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(() => setStatus(active && s !== ALL ? ALL : s))}
              aria-pressed={active}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active ? "border-primary bg-primary text-primary-foreground" : s === ALL ? "border-border bg-background hover:bg-muted" : `${toneClasses[STATUS_TONE[s]]} hover:opacity-80`
              }`}
            >
              {s === ALL ? "All" : STATUS_LABEL[s]}
              <span className="tabular-nums opacity-80">{count}</span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, @username, niche or city" className="h-10 pl-9" aria-label="Search influencers" />
        </div>
        <Select value={reach} onValueChange={(v) => setFilter(() => setReach(v))}>
          <SelectTrigger className="h-10 w-[170px]" aria-label="Reach"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any reach</SelectItem>
            {REACH_OPTIONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={fit} onValueChange={(v) => setFilter(() => setFit(v))}>
          <SelectTrigger className="h-10 w-[170px]" aria-label="Real-estate fit"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any real-estate fit</SelectItem>
            <SelectItem value="YES">Good fit</SelectItem>
            <SelectItem value="MAYBE">Maybe</SelectItem>
            <SelectItem value="NO">Not a fit</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(v) => setFilter(() => setSort(v))}>
          <SelectTrigger className="h-10 w-[170px]" aria-label="Sort by"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="followers">Most followers</SelectItem>
            <SelectItem value="name">Name A–Z</SelectItem>
            <SelectItem value="updated">Recently updated</SelectItem>
          </SelectContent>
        </Select>
        {filtered && (
          <Button variant="ghost" onClick={clear} className="h-10 gap-1">
            <X className="size-4" aria-hidden="true" /> Clear
          </Button>
        )}
      </div>

      {error ? (
        <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-8 text-center">
          <AlertCircle className="size-6 text-destructive" aria-hidden="true" />
          <p className="text-sm">{(error as Error).message}</p>
          <Button variant="outline" onClick={() => mutate()}>Try again</Button>
        </div>
      ) : isLoading && !data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading influencers">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card p-10 text-center">
          <Megaphone className="size-8 text-muted-foreground" aria-hidden="true" />
          {filtered ? (
            <>
              <p className="font-medium">No influencers match these filters</p>
              <Button variant="outline" onClick={clear}>Clear filters</Button>
            </>
          ) : (
            <>
              <p className="font-medium">No influencers yet</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {canCreate ? "Import your influencer Google Sheet in one go, or add people one at a time." : "Nobody has added influencers yet."}
              </p>
              {canCreate && (
                <div className="flex gap-2">
                  <Button onClick={() => setImporting(true)} className="gap-1.5"><Upload className="size-4" aria-hidden="true" /> Import sheet</Button>
                  <Button variant="outline" onClick={() => setAdding(true)}>Add one</Button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Influencer</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Followers</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Niche</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Location</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Real-estate fit</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Contact</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Collabs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-muted/30">
                    <td className="max-w-[260px] px-4 py-2.5">
                      <Link href={`/dashboard/influencers/${item.id}`} className="block truncate font-medium hover:underline">{item.name}</Link>
                      {item.handle && (
                        <a href={item.instagramUrl ?? `https://www.instagram.com/${item.handle}/`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                          <Instagram className="size-3" aria-hidden="true" />@{item.handle}<span className="sr-only"> (opens Instagram)</span>
                        </a>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums">{formatFollowers(item.followers)}</td>
                    <td className="max-w-[200px] px-3 py-2.5"><span className="line-clamp-2 text-xs text-muted-foreground">{item.niches ?? "—"}</span></td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">{item.location ?? "—"}</td>
                    <td className="px-3 py-2.5">
                      {canUpdate ? (
                        <Select value={item.status} onValueChange={(v) => void changeStatus(item, v)}>
                          <SelectTrigger className={`h-8 w-[140px] text-xs ${toneClasses[STATUS_TONE[item.status]]}`} aria-label={`Outreach status for ${item.name}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>{STATUS_ORDER.map((s) => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}</SelectContent>
                        </Select>
                      ) : (
                        <Badge variant={badgeVariant(STATUS_TONE[item.status])}>{STATUS_LABEL[item.status]}</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {item.realEstateFit ? <Badge variant={badgeVariant(FIT_TONE[item.realEstateFit])}>{FIT_LABEL[item.realEstateFit]}</Badge> : <span className="text-xs text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-2.5"><ContactCell item={item} reveal={data.canReveal} /></td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{item._count.collaborations || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden">
            {data.items.map((item) => (
              <li key={item.id}>
                <Link href={`/dashboard/influencers/${item.id}`} className="block rounded-xl border border-border bg-card p-3 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.name}</p>
                      {item.handle && <p className="truncate text-xs text-muted-foreground">@{item.handle}</p>}
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums">{formatFollowers(item.followers)}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge variant={badgeVariant(STATUS_TONE[item.status])}>{STATUS_LABEL[item.status]}</Badge>
                    {item.realEstateFit && <Badge variant={badgeVariant(FIT_TONE[item.realEstateFit])}>{FIT_LABEL[item.realEstateFit]}</Badge>}
                    {item.location && <span className="text-xs text-muted-foreground">{item.location}</span>}
                  </div>
                  {item.niches && <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{item.niches}</p>}
                </Link>
              </li>
            ))}
          </ul>

          <PaginationBar
            info={data}
            isLoading={isLoading}
            label="influencers"
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </>
      )}

      <InfluencerFormDialog open={adding} onOpenChange={setAdding} canReveal={!!data?.canReveal} onSaved={() => void mutate()} />
      <ImportInfluencersDialog open={importing} onOpenChange={setImporting} onImported={() => void mutate()} />
    </div>
  )
}

function ContactCell({ item, reveal }: { item: InfluencerListItem; reveal: boolean }) {
  if (!reveal) {
    const any = item.hasPhone || item.hasEmail
    return any ? (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title="You don't have permission to see contact details">
        <Lock className="size-3" aria-hidden="true" /> On file
      </span>
    ) : <span className="text-xs text-muted-foreground">—</span>
  }
  if (!item.phone && !item.email) return <span className="text-xs text-muted-foreground">—</span>
  return (
    <span className="flex items-center gap-1">
      {item.phone && (
        <a href={`tel:${item.phone}`} className="inline-flex size-8 items-center justify-center rounded-md hover:bg-muted" aria-label={`Call ${item.name}: ${item.phone}`} title={item.phone}>
          <Phone className="size-3.5" aria-hidden="true" />
        </a>
      )}
      {item.email && (
        <a href={`mailto:${item.email}`} className="inline-flex size-8 items-center justify-center rounded-md hover:bg-muted" aria-label={`Email ${item.name}: ${item.email}`} title={item.email}>
          <Mail className="size-3.5" aria-hidden="true" />
        </a>
      )}
    </span>
  )
}
