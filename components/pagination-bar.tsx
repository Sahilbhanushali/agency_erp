"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PAGE_SIZE_OPTIONS } from "@/lib/pagination"

export interface PageInfo {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

/**
 * Server pagination bar for paged lists (same layout as the team todos
 * table). Changing the page size goes back to page 1, so the reader never lands past
 * the end.
 */
export function PaginationBar({
  info,
  isLoading,
  label,
  onPageChange,
  onPageSizeChange,
}: {
  info: PageInfo
  isLoading?: boolean
  /** What the rows are, for the summary: "candidates", "interviews"… */
  label: string
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
}) {
  const { page, pageSize, total, totalPages } = info
  if (total === 0) return null
  const first = (page - 1) * pageSize + 1
  const last = Math.min(page * pageSize, total)

  return (
    <nav
      aria-label={`${label} pages`}
      className="flex flex-col items-center justify-between gap-3 rounded-lg border border-border bg-muted/10 p-3 text-xs text-muted-foreground sm:flex-row"
    >
      <div className="flex items-center gap-2">
        <span id={`${label}-page-size`}>Rows per page:</span>
        <Select value={String(pageSize)} onValueChange={(v) => onPageSizeChange(Number(v))}>
          <SelectTrigger aria-labelledby={`${label}-page-size`} className="h-9 w-[72px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZE_OPTIONS.map((size) => (
              <SelectItem key={size} value={String(size)}>{size}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span aria-live="polite">
          {first}–{last} of {total} {label}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="mr-2 tabular-nums">Page {page} of {totalPages}</span>
        <Button
          variant="outline"
          size="icon"
          className="size-9"
          aria-label="Previous page"
          disabled={page <= 1 || isLoading}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="size-9"
          aria-label="Next page"
          disabled={page >= totalPages || isLoading}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </nav>
  )
}
