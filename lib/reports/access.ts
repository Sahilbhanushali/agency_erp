import { NextResponse } from "next/server"
import { z } from "zod"
import { can, requireSession } from "@/lib/api-auth"
import type { ReportFilters } from "./service"
import { PERIOD_PRESETS, resolvePeriod, type ResolvedPeriod } from "./period"

/**
 * Who may see which performance reports — enforced here for every report endpoint.
 *
 *   reports:read      → company-wide reports and every employee's report
 *   reports:read_own  → only one's own report (all employee filters are forced to self)
 *   reports:export    → exports (still limited by the scope above)
 *   reports:configure → score weights and workload thresholds
 *
 * Client contacts hold none of these by default and therefore see nothing.
 */
export type ReportScope = "all" | "own"

export async function requireReportAccess(opts: { export?: boolean; configure?: boolean } = {}) {
  const auth = await requireSession()
  if (!auth.ok) return { ok: false as const, response: auth.response }
  const [all, own, canExport, canConfigure] = await Promise.all([
    can(auth.session, "reports", "read"),
    can(auth.session, "reports", "read_own"),
    can(auth.session, "reports", "export"),
    can(auth.session, "reports", "configure"),
  ])
  const forbidden = (error: string) => ({ ok: false as const, response: NextResponse.json({ error }, { status: 403 }) })
  if (!all && !own) return forbidden("You do not have access to performance reports.")
  if (opts.export && !canExport) return forbidden("You do not have permission to export reports.")
  if (opts.configure && !canConfigure) return forbidden("You do not have permission to configure report metrics.")
  return {
    ok: true as const,
    userId: auth.userId,
    scope: (all ? "all" : "own") as ReportScope,
    canExport,
    canConfigure,
  }
}

/** "a, b,c" → validated list; missing or empty → []. */
const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (v) => (typeof v === "string" && v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []),
    z.array(item).max(200),
  )

export const filterSchema = z.object({
  period: z.enum(PERIOD_PRESETS).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  employees: csv(z.coerce.number().int().positive()),
  projects: csv(z.string().max(64)),
  clients: csv(z.string().max(64)),
  departments: csv(z.string().max(120)),
  priorities: csv(z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"])),
  source: z.enum(["all", "task", "post"]).optional(),
})

export interface ParsedReportQuery {
  period: ResolvedPeriod
  filters: ReportFilters
}

/** Parses report filters and applies the caller's scope ("own" ⇒ only themselves). */
export function parseReportQuery(
  params: URLSearchParams,
  access: { scope: ReportScope; userId: number },
): { ok: true; value: ParsedReportQuery } | { ok: false; response: NextResponse } {
  const parsed = filterSchema.safeParse(Object.fromEntries(params))
  if (!parsed.success) {
    return { ok: false, response: NextResponse.json({ error: "Invalid report filters", details: parsed.error.flatten().fieldErrors }, { status: 422 }) }
  }
  const q = parsed.data
  if (access.scope === "own" && q.employees.some((id) => id !== access.userId)) {
    return { ok: false, response: NextResponse.json({ error: "You can only view your own report." }, { status: 403 }) }
  }
  return {
    ok: true,
    value: {
      period: resolvePeriod(q.period ?? "this_month", q.from, q.to),
      filters: {
        employeeIds: access.scope === "own" ? [access.userId] : q.employees,
        projectIds: q.projects,
        clientIds: q.clients,
        departments: q.departments,
        priorities: q.priorities,
        source: q.source ?? "all",
      },
    },
  }
}
