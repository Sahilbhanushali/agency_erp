"use client"

import { useState } from "react"
import { CalendarRange, Check, ChevronsUpDown, Download, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useReportQuery } from "./report-query"

const PERIODS = [
  ["today", "Today"],
  ["this_week", "This week"],
  ["last_week", "Last week"],
  ["this_month", "This month"],
  ["last_month", "Last month"],
  ["this_quarter", "This quarter"],
  ["last_quarter", "Last quarter"],
  ["custom", "Custom range"],
] as const

export interface FilterOptions {
  employees: { id: number; name: string; isActive: boolean }[]
  projects: { id: string; name: string }[]
  clients: { id: string; name: string }[]
  departments: string[]
}

/** Checkbox list in a popover, for picking several employees / projects / clients. */
function MultiPick({
  label,
  allLabel,
  options,
  selected,
  onChange,
}: {
  label: string
  allLabel: string
  options: { value: string; label: string; muted?: boolean }[]
  selected: string[]
  onChange: (v: string[]) => void
}) {
  const [q, setQ] = useState("")
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()))
  const text = selected.length === 0 ? allLabel : selected.length === 1 ? options.find((o) => o.value === selected[0])?.label ?? "1 selected" : `${selected.length} selected`
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 w-[170px] justify-between text-xs font-normal" aria-label={`${label}: ${text}`}>
          <span className="truncate">{text}</span>
          <ChevronsUpDown className="size-3.5 opacity-60" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} className="mb-2 h-8 text-xs" />
        <div className="max-h-64 overflow-y-auto">
          <button type="button" onClick={() => onChange([])} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-muted">
            <Check className={`size-3.5 ${selected.length === 0 ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
            {allLabel}
          </button>
          {shown.map((o) => {
            const on = selected.includes(o.value)
            return (
              <button
                type="button"
                key={o.value}
                role="menuitemcheckbox"
                aria-checked={on}
                onClick={() => onChange(on ? selected.filter((v) => v !== o.value) : [...selected, o.value])}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
              >
                <Check className={`size-3.5 ${on ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
                <span className={o.muted ? "text-muted-foreground" : ""}>{o.label}</span>
              </button>
            )
          })}
          {shown.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No matches</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function ReportFilters({
  options,
  periodLabel,
  showEmployee = true,
  canExport,
  exportExtra = "",
}: {
  options?: FilterOptions
  periodLabel?: string
  showEmployee?: boolean
  canExport?: boolean
  /** Extra query for exports, e.g. employees=12 on an employee page. */
  exportExtra?: string
}) {
  const { get, list, set, clear, filterString, activeFilters } = useReportQuery()
  const period = get("period") || "this_month"
  const exportUrl = (format: string, sheet?: string) =>
    `/api/reports/performance/export?${filterString}${exportExtra ? `&${exportExtra}` : ""}&format=${format}${sheet ? `&sheet=${sheet}` : ""}`

  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="report-period" className="text-xs text-muted-foreground">Period</Label>
          <Select value={period} onValueChange={(v) => set({ period: v, ...(v !== "custom" ? { from: null, to: null } : {}) })}>
            <SelectTrigger id="report-period" className="h-9 w-[150px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIODS.map(([v, l]) => (
                <SelectItem key={v} value={v} className="text-xs">{l}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {period === "custom" && (
          <>
            <div className="space-y-1">
              <Label htmlFor="report-from" className="text-xs text-muted-foreground">From</Label>
              <Input id="report-from" type="date" value={get("from")} onChange={(e) => set({ from: e.target.value })} className="h-9 w-[150px] text-xs" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="report-to" className="text-xs text-muted-foreground">To</Label>
              <Input id="report-to" type="date" value={get("to")} onChange={(e) => set({ to: e.target.value })} className="h-9 w-[150px] text-xs" />
            </div>
          </>
        )}
        {showEmployee && options && options.employees.length > 0 && (
          <div className="space-y-1">
            <span className="block text-xs text-muted-foreground">Employees</span>
            <MultiPick
              label="Employees"
              allLabel="All employees"
              options={options.employees.map((e) => ({ value: String(e.id), label: e.isActive ? e.name : `${e.name} (inactive)`, muted: !e.isActive }))}
              selected={list("employees")}
              onChange={(v) => set({ employees: v })}
            />
          </div>
        )}
        {options && options.projects.length > 0 && (
          <div className="space-y-1">
            <span className="block text-xs text-muted-foreground">Projects</span>
            <MultiPick label="Projects" allLabel="All projects" options={options.projects.map((p) => ({ value: p.id, label: p.name }))} selected={list("projects")} onChange={(v) => set({ projects: v })} />
          </div>
        )}
        {options && options.clients.length > 0 && (
          <div className="space-y-1">
            <span className="block text-xs text-muted-foreground">Clients</span>
            <MultiPick label="Clients" allLabel="All clients" options={options.clients.map((c) => ({ value: c.id, label: c.name }))} selected={list("clients")} onChange={(v) => set({ clients: v })} />
          </div>
        )}
        {options && options.departments.length > 0 && (
          <div className="space-y-1">
            <span className="block text-xs text-muted-foreground">Department</span>
            <MultiPick label="Departments" allLabel="All departments" options={options.departments.map((d) => ({ value: d, label: d }))} selected={list("departments")} onChange={(v) => set({ departments: v })} />
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="report-source" className="text-xs text-muted-foreground">Work type</Label>
          <Select value={get("source") || "all"} onValueChange={(v) => set({ source: v === "all" ? null : v })}>
            <SelectTrigger id="report-source" className="h-9 w-[150px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">Tasks & posts</SelectItem>
              <SelectItem value="task" className="text-xs">Tasks</SelectItem>
              <SelectItem value="post" className="text-xs">Post deliverables</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <span className="block text-xs text-muted-foreground">Priority</span>
          <MultiPick
            label="Priority"
            allLabel="Any priority"
            options={["URGENT", "HIGH", "MEDIUM", "LOW"].map((p) => ({ value: p, label: p.charAt(0) + p.slice(1).toLowerCase() }))}
            selected={list("priorities")}
            onChange={(v) => set({ priorities: v })}
          />
        </div>
        <div className="ml-auto flex items-end gap-2">
          {activeFilters > 0 && (
            <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={clear}>
              <X aria-hidden="true" /> Clear filters ({activeFilters})
            </Button>
          )}
          {canExport && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="h-9 text-xs">
                  <Download aria-hidden="true" /> Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="text-xs">Current period & filters</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><a href={exportUrl("pdf")}>PDF summary</a></DropdownMenuItem>
                <DropdownMenuItem asChild><a href={exportUrl("xlsx")}>Excel workbook (all sheets)</a></DropdownMenuItem>
                <DropdownMenuItem asChild><a href={exportUrl("csv")}>CSV — employee summary</a></DropdownMenuItem>
                <DropdownMenuItem asChild><a href={exportUrl("csv", "tasks")}>CSV — task details</a></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {periodLabel && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarRange className="size-3.5" aria-hidden="true" />
          Reporting period: <span className="font-medium text-foreground">{periodLabel}</span>
          <span className="hidden sm:inline">· figures “as of” the end of the period, or now while it is running</span>
        </p>
      )}
    </div>
  )
}
