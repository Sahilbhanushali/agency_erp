import { type NextRequest, NextResponse } from "next/server"
import { parseReportQuery, requireReportAccess } from "@/lib/reports/access"
import { change, completionTrend } from "@/lib/reports/metrics"
import { REPORT_TZ_OFFSET_MINUTES as TZ } from "@/lib/reports/period"
import { getReportSettings, loadEmployees, loadWorkRows, projectContribution, summarise } from "@/lib/reports/service"

export const dynamic = "force-dynamic"

/** One employee's performance report for the selected period and filters. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const access = await requireReportAccess()
  if (!access.ok) return access.response
  const id = Number((await context.params).id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid employee" }, { status: 422 })
  if (access.scope === "own" && id !== access.userId) {
    return NextResponse.json({ error: "You can only view your own report." }, { status: 403 })
  }

  const params = new URLSearchParams(request.nextUrl.searchParams)
  params.set("employees", String(id))
  const query = parseReportQuery(params, access)
  if (!query.ok) return query.response
  const { period, filters } = query.value

  try {
    const [employees, settings, { rows, notes }] = await Promise.all([
      loadEmployees({}),
      getReportSettings(),
      loadWorkRows(period, filters),
    ])
    const employee = employees.find((e) => e.id === id)
    if (!employee) return NextResponse.json({ error: "Employee not found" }, { status: 404 })
    const [summary] = summarise([employee], rows, period, settings)
    const m = summary.metrics, p = summary.previous

    return NextResponse.json({
      scope: access.scope,
      canExport: access.canExport,
      period: { preset: period.preset, label: period.label, from: period.from, to: period.to, unit: period.unit },
      employee,
      metrics: m,
      previous: p,
      changes: {
        completedInPeriod: change(m.completedInPeriod, p.completedInPeriod),
        completionRate: change(m.completionRate, p.completionRate),
        onTimeRate: change(m.onTimeRate, p.onTimeRate),
        overdue: change(m.overdue, p.overdue),
        avgCompletionHours: change(m.avgCompletionHours, p.avgCompletionHours),
      },
      score: summary.score,
      workload: summary.workload,
      trend: completionTrend(rows, period, TZ, period.unit),
      priorities: (["URGENT", "HIGH", "MEDIUM", "LOW"] as const).map((pr) => ({
        priority: pr,
        completed: rows.filter((r) => r.priority === pr && !r.cancelled && r.completedAt && r.completedAt >= period.from && r.completedAt < period.to).length,
        open: rows.filter((r) => r.priority === pr && !r.cancelled && !r.reassignedAway && !r.completedAt).length,
      })),
      projects: projectContribution(rows, [employee], period).map((pr) => ({ ...pr, members: undefined })),
      settings,
      notes,
    })
  } catch (error) {
    console.error("[reports/performance/employee] failed:", error)
    return NextResponse.json({ error: "Could not build the report" }, { status: 500 })
  }
}
