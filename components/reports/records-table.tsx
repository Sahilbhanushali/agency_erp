"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ExternalLink, Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LoadError } from "@/components/load-error"
import { duration, fetchJson, shortDate } from "./report-query"

export type RecordView = "assigned" | "completed" | "open" | "overdue" | "late" | "onTime" | "noDue" | "cancelled" | "all"

export const VIEW_LABELS: Record<RecordView, string> = {
  all: "All work in period",
  assigned: "Assigned in period",
  completed: "Completed in period",
  open: "Open",
  overdue: "Overdue",
  late: "Completed late",
  onTime: "Completed on time",
  noDue: "Completed without a due date",
  cancelled: "Cancelled",
}

interface Item {
  itemId: string
  title: string
  url: string
  source: "task" | "post"
  projectName: string | null
  priority: string | null
  assignee: string
  assignedAt: string
  assignedAtIsProxy: boolean
  dueAt: string | null
  completedAt: string | null
  completionHours: number | null
  state: string
  deadline: string
  shared: boolean
  reopened: boolean
}

const DEADLINE_VARIANT: Record<string, "success" | "destructive" | "warning" | "neutral" | "info"> = {
  "On time": "success",
  Late: "destructive",
  Overdue: "destructive",
  Due: "info",
  "No due date": "neutral",
  "—": "neutral",
}

const COLUMNS = [
  ["title", "Task"],
  ["project", "Project"],
  ["assignee", "Assignee"],
  ["priority", "Priority"],
  ["assignedAt", "Assigned"],
  ["dueAt", "Due"],
  ["completedAt", "Completed"],
  ["completionHours", "Time taken*"],
  ["deadline", "Deadline"],
] as const

/** The records behind a figure: searchable, sortable, paginated on the server. */
export function RecordsTable({ filterString, view, showAssignee = true }: { filterString: string; view: RecordView; showAssignee?: boolean }) {
  const [search, setSearch] = useState("")
  const [debounced, setDebounced] = useState("")
  const [state, setState] = useState("ALL")
  const [sort, setSort] = useState<string>(view === "completed" || view === "late" || view === "onTime" ? "completedAt" : "dueAt")
  const [dir, setDir] = useState<"asc" | "desc">("asc")
  const [page, setPage] = useState(1)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => setPage(1), [filterString, view, debounced, state, sort, dir])

  const q = new URLSearchParams(filterString)
  q.set("view", view)
  q.set("sort", sort)
  q.set("dir", dir)
  q.set("page", String(page))
  q.set("pageSize", "20")
  if (debounced) q.set("search", debounced)
  if (state !== "ALL") q.set("state", state)
  const { data, error, isLoading, mutate } = useSWR<{ items: Item[]; total: number; totalPages: number }>(
    `/api/reports/performance/items?${q}`,
    fetchJson,
    { keepPreviousData: true },
  )
  const toggleSort = (key: string) => {
    if (sort === key) setDir(dir === "asc" ? "desc" : "asc")
    else {
      setSort(key)
      setDir("asc")
    }
  }
  const cols = COLUMNS.filter(([k]) => showAssignee || k !== "assignee")

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search task, project, client, person" aria-label="Search records" className="h-9 pl-8 text-xs" />
        </div>
        <Select value={state} onValueChange={setState}>
          <SelectTrigger aria-label="Filter by status" className="h-9 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {["ALL", "Completed", "In progress", "Pending", "Blocked", "Reassigned", "Cancelled"].map((s) => (
              <SelectItem key={s} value={s} className="text-xs">{s === "ALL" ? "Any status" : s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {data && <span className="text-xs text-muted-foreground" aria-live="polite">{data.total} records</span>}
      </div>

      {error && !data ? (
        <LoadError what="the records" error={error} onRetry={() => mutate()} />
      ) : isLoading && !data ? (
        <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
      ) : !data || data.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          No {VIEW_LABELS[view].toLowerCase()} records for this period and these filters.
        </p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                {cols.map(([key, label]) => (
                  <TableHead key={key} className="whitespace-nowrap text-xs">
                    <button type="button" onClick={() => toggleSort(key)} className="inline-flex items-center gap-1 hover:text-foreground" aria-label={`Sort by ${label}`}>
                      {label}
                      {sort === key && (dir === "asc" ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />)}
                    </button>
                  </TableHead>
                ))}
                <TableHead className="text-xs">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((r) => (
                <TableRow key={`${r.itemId}-${r.assignee}`}>
                  <TableCell className="max-w-[260px] text-xs">
                    <Link href={r.url} className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary hover:underline">
                      <span className="truncate" title={r.title}>{r.title}</span>
                      <ExternalLink className="size-3 shrink-0 opacity-60" aria-hidden="true" />
                    </Link>
                    <span className="block text-xs text-muted-foreground">{r.source === "post" ? "Post deliverable" : "Task"}{r.shared ? " · shared" : ""}</span>
                  </TableCell>
                  <TableCell className="max-w-[160px] truncate text-xs" title={r.projectName ?? ""}>{r.projectName ?? "—"}</TableCell>
                  {showAssignee && <TableCell className="whitespace-nowrap text-xs">{r.assignee}</TableCell>}
                  <TableCell className="text-xs">{r.priority ? r.priority.charAt(0) + r.priority.slice(1).toLowerCase() : <span className="text-muted-foreground">Not set</span>}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs" title={r.assignedAtIsProxy ? "Assignment not recorded — this is the creation date" : undefined}>
                    {shortDate(r.assignedAt)}{r.assignedAtIsProxy && <span className="text-muted-foreground">*</span>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{shortDate(r.dueAt)}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{shortDate(r.completedAt)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right text-xs tabular-nums">{duration(r.completionHours)}</TableCell>
                  <TableCell className="text-xs"><Badge variant={DEADLINE_VARIANT[r.deadline] ?? "neutral"}>{r.deadline}</Badge></TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{r.state}{r.reopened && <span className="block text-muted-foreground">Reopened later</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>* Time taken is elapsed time from assignment (or recorded start) to completion, not hours worked. An asterisk on a date means assignment wasn’t recorded, so it’s the creation date.</span>
            {data.totalPages > 1 && (
              <span className="flex items-center gap-2">
                <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft /></Button>
                Page {page} of {data.totalPages}
                <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}><ChevronRight /></Button>
              </span>
            )}
          </div>
        </>
      )}
    </div>
  )
}

/** "Overdue: 7" → the seven records, in a dialog. */
export function RecordsDialog({
  open,
  onOpenChange,
  view,
  filterString,
  title,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  view: RecordView
  filterString: string
  title?: string
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{title ?? VIEW_LABELS[view]}</DialogTitle>
          <DialogDescription className="text-xs">The records behind this figure, for the current period and filters.</DialogDescription>
        </DialogHeader>
        {open && <RecordsTable filterString={filterString} view={view} />}
      </DialogContent>
    </Dialog>
  )
}
