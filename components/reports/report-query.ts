"use client"

import { useCallback, useMemo } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

/**
 * Report filters live in the URL, so they survive moving between report sections and
 * an employee's page, and a report can be shared as a link.
 */
export const FILTER_KEYS = ["period", "from", "to", "employees", "projects", "clients", "departments", "priorities", "source"] as const
export type FilterKey = (typeof FILTER_KEYS)[number]

export function useReportQuery() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const get = useCallback((k: string) => params.get(k) ?? "", [params])
  const list = useCallback((k: FilterKey) => (params.get(k) ? params.get(k)!.split(",").filter(Boolean) : []), [params])

  const set = useCallback(
    (changes: Partial<Record<string, string | string[] | null>>) => {
      const next = new URLSearchParams(params.toString())
      for (const [k, v] of Object.entries(changes)) {
        const value = Array.isArray(v) ? v.join(",") : v
        if (!value) next.delete(k)
        else next.set(k, value)
      }
      router.replace(`${pathname}?${next.toString()}`, { scroll: false })
    },
    [params, pathname, router],
  )

  /** Only the filter keys — what every report API call takes. */
  const filterString = useMemo(() => {
    const q = new URLSearchParams()
    for (const k of FILTER_KEYS) if (params.get(k)) q.set(k, params.get(k)!)
    if (!q.get("period")) q.set("period", "this_month")
    return q.toString()
  }, [params])

  const clear = useCallback(() => {
    const next = new URLSearchParams(params.toString())
    for (const k of FILTER_KEYS) if (k !== "period") next.delete(k)
    router.replace(`${pathname}?${next.toString()}`, { scroll: false })
  }, [params, pathname, router])

  const activeFilters = FILTER_KEYS.filter((k) => !["period", "from", "to"].includes(k) && params.get(k)).length
  return { get, list, set, clear, filterString, activeFilters }
}

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "n/a" : `${v}%`)
export const num = (v: number | null | undefined) => (v === null || v === undefined ? "n/a" : String(v))
/** Elapsed hours as a readable duration (this is elapsed time, never "hours worked"). */
export const duration = (h: number | null | undefined) =>
  h === null || h === undefined ? "n/a" : h < 24 ? `${Math.round(h * 10) / 10} h` : `${Math.round((h / 24) * 10) / 10} days`
export const shortDate = (d: string | Date | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(d)) : "—"
export const bucketLabel = (b: string) => {
  if (/^\d{4}-\d{2}$/.test(b)) return new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${b}-01T00:00:00Z`))
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${b}T00:00:00Z`))
}

export const fetchJson = async (url: string) => {
  const res = await fetch(url, { credentials: "include" })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`)
  return body
}
