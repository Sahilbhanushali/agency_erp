import { type NextRequest, NextResponse } from "next/server"
import ExcelJS from "exceljs"
import { jsPDF } from "jspdf"
import autoTable from "jspdf-autotable"
import { parseReportQuery, requireReportAccess } from "@/lib/reports/access"
import type { MetricSet } from "@/lib/reports/metrics"
import {
  companyOverview,
  getReportSettings,
  itemsFor,
  loadEmployees,
  loadWorkRows,
  projectContribution,
  summarise,
} from "@/lib/reports/service"

export const dynamic = "force-dynamic"

const MAX_TASK_ROWS = 10_000
const fmtDate = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(d) : ""
const na = (v: number | null, suffix = "") => (v === null ? "n/a" : `${v}${suffix}`)

/**
 * Exports the same figures the report screen shows (same service, same filters, same
 * scope). GET ?format=csv|xlsx|pdf[&sheet=employees|tasks][&employees=ID] + report filters.
 */
export async function GET(request: NextRequest) {
  const access = await requireReportAccess({ export: true })
  if (!access.ok) return access.response
  const query = parseReportQuery(request.nextUrl.searchParams, access)
  if (!query.ok) return query.response
  const format = request.nextUrl.searchParams.get("format") ?? "xlsx"
  const sheet = request.nextUrl.searchParams.get("sheet") === "tasks" ? "tasks" : "employees"
  if (!["csv", "xlsx", "pdf"].includes(format)) return NextResponse.json({ error: "Unknown format" }, { status: 422 })
  const { period, filters } = query.value

  try {
    const [allEmployees, settings, { rows, notes }] = await Promise.all([loadEmployees(filters), getReportSettings(), loadWorkRows(period, filters)])
    const employees = filters.employeeIds?.length ? allEmployees.filter((e) => filters.employeeIds!.includes(e.id)) : allEmployees
    const names = new Map(allEmployees.map((e) => [e.id, e.name]))
    const summaries = summarise(employees, rows, period, settings)
    const overview = companyOverview(rows, employees, period)
    const projects = projectContribution(rows, employees, period)
    const tasks = itemsFor(rows, "all", period).slice(0, MAX_TASK_ROWS)
    const generated = new Date()
    const scopeLabel = employees.length === 1 ? employees[0].name : `${employees.length} employees`
    const base = `performance-${period.preset}-${generated.toISOString().slice(0, 10)}`

    const employeeHeader = [
      "Employee", "Designation", "Department", "Active", "Assigned (period)", "Completed of assigned", "Completion rate %",
      "Completed in period", "On time", "Late", "No due date", "On-time rate %", "Open", "Overdue", "Overdue rate %",
      "Avg hours to complete*", "Rework rate %", "Reopen rate %", "Workload", "Score", "Score note",
    ]
    const employeeRow = (s: (typeof summaries)[number]) => {
      const m: MetricSet = s.metrics
      return [
        s.employee.name, s.employee.designation ?? "", s.employee.department ?? "", s.employee.isActive ? "Yes" : "No",
        m.assigned, m.completedOfAssigned, na(m.completionRate), m.completedInPeriod, m.onTime, m.late, m.completedWithoutDue,
        na(m.onTimeRate), m.open, m.overdue, na(m.overdueRate), na(m.avgCompletionHours), na(m.reworkRate), na(m.reopenRate),
        s.workload, s.score.status === "scored" ? s.score.score : "", s.score.status === "scored" ? "" : s.score.reason,
      ]
    }
    const taskHeader = ["Task", "Type", "Project", "Client", "Assignee", "Priority", "Assigned", "Due", "Completed", "Status", "Deadline", "Hours to complete*", "Shared"]
    const taskRow = (t: (typeof tasks)[number]) => [
      t.title, t.source === "post" ? "Post deliverable" : "Task", t.projectName ?? "", t.clientName ?? "", names.get(t.assigneeId) ?? "Former member",
      t.priority ?? "Not set", fmtDate(t.assignedAt) + (t.assignedAtIsProxy ? " (created)" : ""), fmtDate(t.dueAt), fmtDate(t.completedAt),
      t.state, t.deadline, t.completionHours ?? "", t.shared ? "Yes" : "No",
    ]
    const footnote = "* From assignment (or recorded start) to completion — elapsed time, not hours worked. Score is an internal management indicator, not an objective measure of a person's value."

    if (format === "csv") {
      const esc = (v: unknown) => {
        const s = String(v ?? "")
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const lines = [
        [`Employee performance — ${sheet === "tasks" ? "task details" : "summary"}`],
        [`Period: ${period.label}`], [`Generated: ${generated.toISOString()}`], [`Scope: ${scopeLabel}`], [],
        sheet === "tasks" ? taskHeader : employeeHeader,
        ...(sheet === "tasks" ? tasks.map(taskRow) : summaries.map(employeeRow)),
        [], [footnote],
      ]
      return new NextResponse("﻿" + lines.map((l) => l.map(esc).join(",")).join("\r\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${base}-${sheet}.csv"`,
        },
      })
    }

    if (format === "xlsx") {
      const wb = new ExcelJS.Workbook()
      wb.creator = "itsmeDezino Agency Platform"
      wb.created = generated
      const addSheet = (name: string, header: string[], data: unknown[][]) => {
        const ws = wb.addWorksheet(name)
        ws.addRow([`${name} — ${period.label}`]).font = { bold: true, size: 13 }
        ws.addRow([`Generated ${generated.toISOString()} · Scope: ${scopeLabel}`]).font = { italic: true, color: { argb: "FF666666" } }
        ws.addRow([])
        const h = ws.addRow(header)
        h.font = { bold: true }
        h.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFEFEF" } }))
        data.forEach((r) => ws.addRow(r))
        ws.columns.forEach((col, i) => (col.width = Math.min(48, Math.max(12, (header[i] ?? "").length + 2))))
        ws.views = [{ state: "frozen", ySplit: 4 }]
        return ws
      }
      const k = overview.kpis
      addSheet("Overview", ["Metric", "Value"], [
        ["Employees (active / total)", `${k.activeEmployees} / ${k.totalEmployees}`],
        ["Assigned in period", k.assigned], ["Completed of assigned", k.completedOfAssigned], ["Completion rate %", na(k.completionRate)],
        ["Completed in period", k.completedInPeriod], ["On-time rate %", na(k.onTimeRate)], ["Late completions", k.late],
        ["Open now", k.open], ["Overdue now", k.overdue], ["Blocked", k.blocked],
        ["Avg hours to complete*", na(k.avgCompletionHours)], ["Rework rate %", na(k.reworkRate)],
        [], ["Data notes", ""], ["Tasks from before history was recorded", notes.preHistoryTasks],
        ["Delivered posts with no recorded delivery time (excluded)", notes.postsWithoutDeliveryTime], [], [footnote, ""],
      ])
      addSheet("Employee Performance", employeeHeader, summaries.map(employeeRow))
      addSheet("Task Details", taskHeader, tasks.map(taskRow))
      addSheet("Project Contribution", ["Project", "Client", "Employee", "Assigned", "Completed", "Open", "Overdue", "Share of project completions %"],
        projects.flatMap((p) => p.members.map((m) => [p.projectName, p.clientName ?? "", m.name, m.assigned, m.completed, m.open, m.overdue, na(m.share)])))
      addSheet("Workload Analysis", ["Employee", "Workload", "Open", "Overdue", "High/urgent open", "Due in 7 days", "Blocked"],
        summaries.map((s) => [s.employee.name, s.workload, s.metrics.open, s.metrics.overdue, s.metrics.highPriorityOpen, s.metrics.dueNext7Days, s.metrics.blocked]))
      const buffer = await wb.xlsx.writeBuffer()
      return new NextResponse(buffer as ArrayBuffer, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${base}.xlsx"`,
        },
      })
    }

    // PDF — management summary.
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" })
    doc.setFontSize(16).text("Employee Performance Report", 40, 44)
    doc.setFontSize(9).setTextColor(100).text(`itsmeDezino Agency Platform · ${period.label} · ${scopeLabel} · Generated ${fmtDate(generated)}`, 40, 60)
    doc.setTextColor(0)
    const k = overview.kpis
    autoTable(doc, {
      startY: 74,
      head: [["Assigned", "Completed of assigned", "Completion rate", "Completed in period", "On-time rate", "Late", "Open", "Overdue", "Avg hours*"]],
      body: [[k.assigned, k.completedOfAssigned, na(k.completionRate, "%"), k.completedInPeriod, na(k.onTimeRate, "%"), k.late, k.open, k.overdue, na(k.avgCompletionHours)]],
      styles: { fontSize: 8 },
      headStyles: { fillColor: [30, 41, 59] },
    })
    autoTable(doc, {
      head: [["Employee", "Assigned", "Completion %", "Completed", "On-time %", "Late", "Open", "Overdue", "Rework %", "Workload", "Score"]],
      body: summaries.map((s) => [
        s.employee.name, s.metrics.assigned, na(s.metrics.completionRate), s.metrics.completedInPeriod, na(s.metrics.onTimeRate), s.metrics.late,
        s.metrics.open, s.metrics.overdue, na(s.metrics.reworkRate), s.workload, s.score.status === "scored" ? s.score.score : "Insufficient data",
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [30, 41, 59] },
    })
    if (projects.length) {
      autoTable(doc, {
        head: [["Project", "Client", "Assigned", "Completed", "Open", "Overdue", "Completion %", "On-time %"]],
        body: projects.slice(0, 60).map((p) => [p.projectName, p.clientName ?? "", p.assigned, p.completed, p.open, p.overdue, na(p.completionRate), na(p.onTimeRate)]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [30, 41, 59] },
      })
    }
    if (employees.length === 1 && tasks.length) {
      autoTable(doc, {
        head: [["Task", "Project", "Priority", "Assigned", "Due", "Completed", "Status", "Deadline"]],
        body: tasks.slice(0, 300).map((t) => [t.title, t.projectName ?? "", t.priority ?? "Not set", fmtDate(t.assignedAt), fmtDate(t.dueAt), fmtDate(t.completedAt), t.state, t.deadline]),
        styles: { fontSize: 7 },
        headStyles: { fillColor: [30, 41, 59] },
      })
    }
    const y = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 500
    doc.setFontSize(7).setTextColor(110).text(doc.splitTextToSize(footnote, 760), 40, Math.min(y + 18, 570))
    return new NextResponse(doc.output("arraybuffer"), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${base}.pdf"` },
    })
  } catch (error) {
    console.error("[reports/performance/export] failed:", error)
    return NextResponse.json({ error: "Could not export the report" }, { status: 500 })
  }
}
