import { z } from "zod"

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const
const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100

const schema = z.object({
  page: z.coerce.number().int().min(1).max(100_000),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
})

export interface PageRequest {
  page: number
  pageSize: number
  skip: number
  take: number
}

/**
 * Paging requested by `?page=&pageSize=`. Null when `page` is absent: list routes
 * that other screens read in full (pickers, dropdowns) keep returning a plain array
 * to those callers, and only screens that ask for a page get one.
 * An invalid value is clamped rather than refused, so a stale URL still loads.
 */
export function parsePagination(searchParams: URLSearchParams): PageRequest | null {
  if (!searchParams.has("page")) return null
  const parsed = schema.safeParse({
    page: searchParams.get("page"),
    pageSize: searchParams.get("pageSize") ?? undefined,
  })
  const page = parsed.success ? parsed.data.page : 1
  const pageSize = parsed.success ? parsed.data.pageSize : DEFAULT_PAGE_SIZE
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize }
}

export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export function paginated<T>(items: T[], total: number, p: PageRequest): Paginated<T> {
  return { items, total, page: p.page, pageSize: p.pageSize, totalPages: Math.max(1, Math.ceil(total / p.pageSize)) }
}
