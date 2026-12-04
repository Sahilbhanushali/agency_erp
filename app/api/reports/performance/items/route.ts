import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { parseReportQuery, requireReportAccess } from "@/lib/reports/access"
import { ITEM_VIEWS, itemsFor, loadEmployees, loadWorkRows } from "@/lib/reports/service"

export const dynamic = "force-dynamic"

const extra = z.object({
  view: z.enum(ITEM_VIEWS).default("all"),
  search: z.string().trim().max(100).optional(),
  state: z.enum(["Completed", "In progress", "Pending", "Blocked", "Cancelled", "Reassigned"]).optional(),
  sort: z.enum(["title", "project", "priority", "assignedAt", "dueAt", "completedAt", "completionHours", "deadline", "assignee"]).default("dueAt"),
  dir: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
})

/**
 * The records behind a number: every KPI and table cell links here with its view, so
 * "Overdue: 7" opens exactly those seven items. Paginated server-side.
 */
export async function GET(request: NextRequest) {
  const access = await requireReportAccess()
  if (!access.ok) return access.response
  const query = parseReportQuery(request.nextUrl.searchParams, access)
  if (!query.ok) return query.response
  const opts = extra.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!opts.success) return NextResponse.json({ error: "Invalid parameters" }, { status: 422 })
  const { view, search, state, sort, dir, page, pageSize } = opts.data
  const { period, filters } = query.value

  try {
    const [{ rows }, employees] = await Promise.all([loadWorkRows(period, filters), loadEmployees({})])
    const names = new Map(employees.map((e) => [e.id, e.name]))
    const PRIORITY_ORDER = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const
    let items = itemsFor(rows, view, period).map((r) => ({ ...r, assignee: names.get(r.assigneeId) ?? "Former member" }))
    if (search) {
      const q = search.toLowerCase()
      items = items.filter((r) => [r.title, r.projectName, r.clientName, r.assignee].some((v) => v?.toLowerCase().includes(q)))
    }
    if (state) items = items.filter((r) => r.state === state)

    const key = (r: (typeof items)[number]): string | number => {
      switch (sort) {
        case "title": return r.title.toLowerCase()
        case "project": return (r.projectName ?? "").toLowerCase()
        case "priority": return r.priority ? PRIORITY_ORDER[r.priority] : 9
        case "assignee": return r.assignee.toLowerCase()
        case "deadline": return r.deadline
        case "completionHours": return r.completionHours ?? Number.MAX_SAFE_INTEGER
        default: {
          const d = r[sort]
          return d ? d.getTime() : Number.MAX_SAFE_INTEGER // empty dates last
        }
      }
    }
    items.sort((a, b) => {
      const x = key(a), y = key(b)
      return (x < y ? -1 : x > y ? 1 : 0) * (dir === "asc" ? 1 : -1)
    })

    const total = items.length
    return NextResponse.json({
      period: { label: period.label },
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      items: items.slice((page - 1) * pageSize, page * pageSize),
    })
  } catch (error) {
    console.error("[reports/performance/items] failed:", error)
    return NextResponse.json({ error: "Could not load the records" }, { status: 500 })
  }
}
