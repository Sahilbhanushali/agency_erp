"use client"

import { useEffect, useState } from "react"
import useSWR from "swr"
import { Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LoadError } from "@/components/load-error"
import { PaginationBar } from "@/components/pagination-bar"
import { TEMPLATES } from "@/lib/mail/templates"

/* eslint-disable @typescript-eslint/no-explicit-any -- payload from /api/settings/email/logs */

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load the log")
  return body
}

const SOURCE: Record<string, string> = { org: "Organization mailbox", env: "Server environment", settings: "Saved setting" }
const sourceLabel = (s: string | null) => (!s ? "—" : s.startsWith("user:") ? "Sender's own mailbox" : SOURCE[s] ?? s)
const nameOf = (key: string | null) => TEMPLATES.find((t) => t.key === key)?.name ?? key ?? "—"

/** Every email the app tried to send, so each flow can be seen to work (or why not). */
export function LogTab() {
  const [status, setStatus] = useState("all")
  const [template, setTemplate] = useState("all")
  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => setPage(1), [status, template, q, pageSize])
  const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (status !== "all") qs.set("status", status)
  if (template !== "all") qs.set("template", template)
  if (q) qs.set("search", q)
  const { data, error, isLoading, mutate } = useSWR(`/api/settings/email/logs?${qs}`, fetcher, { keepPreviousData: true, refreshInterval: 30_000 })
  return (
    <Card>
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm">Delivery log</CardTitle>
            <CardDescription className="text-xs">Each email the app tried to send: to whom, from which mailbox, and whether the mail server accepted it.</CardDescription>
          </div>
          {data && (
            <div className="flex gap-2 text-xs">
              <Badge variant="success">{data.lastWeek.SENT ?? 0} sent</Badge>
              <Badge variant={data.lastWeek.FAILED ? "destructive" : "neutral"}>{data.lastWeek.FAILED ?? 0} failed</Badge>
              <Badge variant="neutral">{data.lastWeek.SKIPPED ?? 0} skipped</Badge>
              <span className="self-center text-muted-foreground">last 7 days</span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search recipient or subject" aria-label="Search the log" className="h-9 pl-8" />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Filter by result" className="h-9 w-[140px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any result</SelectItem>
              <SelectItem value="SENT">Sent</SelectItem>
              <SelectItem value="FAILED">Failed</SelectItem>
              <SelectItem value="SKIPPED">Skipped</SelectItem>
            </SelectContent>
          </Select>
          <Select value={template} onValueChange={setTemplate}>
            <SelectTrigger aria-label="Filter by email" className="h-9 w-[220px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Every email</SelectItem>
              {TEMPLATES.map((t) => <SelectItem key={t.key} value={t.key}>{t.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 p-0 pb-3">
        {error && !data ? (
          <div className="px-4"><LoadError what="the delivery log" error={error} onRetry={() => mutate()} /></div>
        ) : !data ? (
          <div className="space-y-2 px-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : data.items.length === 0 ? (
          <p className="mx-4 rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Nothing logged yet{status !== "all" || template !== "all" || q ? " for these filters" : ". Emails appear here as they are sent"}.</p>
        ) : (
          <div className={isLoading ? "opacity-60" : ""}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">When</TableHead>
                  <TableHead className="text-xs">Email</TableHead>
                  <TableHead className="text-xs">To</TableHead>
                  <TableHead className="text-xs">From</TableHead>
                  <TableHead className="text-xs">Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</TableCell>
                    <TableCell className="max-w-[260px]">
                      <span className="block truncate text-sm" title={r.subject}>{r.subject}</span>
                      <span className="block truncate text-xs text-muted-foreground">{nameOf(r.templateKey)}{r.actor?.name ? ` · by ${r.actor.name}` : ""}</span>
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate text-xs">{r.toAddress}</TableCell>
                    <TableCell className="text-xs">
                      <span className="block">{r.fromAddress ?? "—"}</span>
                      <span className="block text-muted-foreground">{sourceLabel(r.senderSource)}</span>
                    </TableCell>
                    <TableCell className="max-w-[260px]">
                      <Badge variant={r.status === "SENT" ? "success" : r.status === "FAILED" ? "destructive" : "neutral"}>{r.status === "SENT" ? "Sent" : r.status === "FAILED" ? "Failed" : "Skipped"}</Badge>
                      {r.error && <span className="mt-1 block text-xs text-muted-foreground" title={r.error}>{r.error.slice(0, 140)}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {data && data.total > 0 && (
          <div className="px-4">
            <PaginationBar info={{ page, pageSize, total: data.total, totalPages: data.totalPages }} isLoading={isLoading} label="emails" onPageChange={setPage} onPageSizeChange={setPageSize} />
          </div>
        )}
      </CardContent>
    </Card>
  )
}
