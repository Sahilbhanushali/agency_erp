import { type NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { parseReportQuery, requireReportAccess } from "@/lib/reports/access"
import {
  companyOverview,
  getReportSettings,
  loadEmployees,
  loadWorkRows,
  projectContribution,
  summarise,
} from "@/lib/reports/service"

export const dynamic = "force-dynamic"

/**
 * Employee performance overview: KPIs, trends, distributions, the per-employee table and
 * project contribution — all for the same period and filters, all computed server-side.
 * GET /api/reports/performance?period=this_month&employees=1,2&projects=…&source=task
 */
export async function GET(request: NextRequest) {
  const access = await requireReportAccess()
  if (!access.ok) return access.response
  const query = parseReportQuery(request.nextUrl.searchParams, access)
  if (!query.ok) return query.response
  const { period, filters } = query.value

  try {
    const [allEmployees, settings, { rows, notes }, projects, clients] = await Promise.all([
      loadEmployees(filters),
      getReportSettings(),
      loadWorkRows(period, filters),
      access.scope === "all"
        ? prisma.project.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 500 })
        : [],
      access.scope === "all" ? prisma.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" }, take: 500 }) : [],
    ])
    const employees = filters.employeeIds?.length ? allEmployees.filter((e) => filters.employeeIds!.includes(e.id)) : allEmployees
    const summaries = summarise(employees, rows, period, settings)

    return NextResponse.json({
      scope: access.scope,
      canExport: access.canExport,
      canConfigure: access.canConfigure,
      period: { preset: period.preset, label: period.label, from: period.from, to: period.to, unit: period.unit },
      overview: companyOverview(rows, employees, period),
      employees: summaries.map((s) => ({
        id: s.employee.id,
        name: s.employee.name,
        avatar: s.employee.avatar,
        designation: s.employee.designation,
        department: s.employee.department,
        role: s.employee.role,
        isActive: s.employee.isActive,
        metrics: s.metrics,
        previous: s.previous,
        score: s.score,
        workload: s.workload,
        projects: s.projects,
      })),
      projects: projectContribution(rows, employees, period),
      settings,
      notes,
      options: {
        employees: access.scope === "all" ? allEmployees.map((e) => ({ id: e.id, name: e.name, isActive: e.isActive })) : [],
        projects,
        clients,
        departments: [...new Set(allEmployees.map((e) => e.department).filter((d): d is string => !!d))].sort(),
      },
    })
  } catch (error) {
    console.error("[reports/performance] failed:", error)
    return NextResponse.json({ error: "Could not build the report" }, { status: 500 })
  }
}
