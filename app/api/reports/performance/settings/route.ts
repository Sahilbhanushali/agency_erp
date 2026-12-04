import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { logAuditAction } from "@/lib/audit"
import { requireReportAccess } from "@/lib/reports/access"
import { getReportSettings } from "@/lib/reports/service"

const weight = z.number().min(0).max(100)
const schema = z.object({
  weights: z
    .object({ completion: weight, onTime: weight, quality: weight, priority: weight, workload: weight })
    .refine((w) => Math.round(Object.values(w).reduce((a, b) => a + b, 0)) === 100, "Weights must add up to 100"),
  thresholds: z
    .object({
      low: z.number().int().min(0).max(500),
      high: z.number().int().min(1).max(500),
      overloaded: z.number().int().min(1).max(500),
      minSample: z.number().int().min(1).max(500),
    })
    .refine((t) => t.low < t.high && t.high < t.overloaded, "Thresholds must increase: low < high < overloaded"),
})

export async function GET() {
  const access = await requireReportAccess()
  if (!access.ok) return access.response
  return NextResponse.json({ settings: await getReportSettings(), canConfigure: access.canConfigure })
}

/** Score weights and workload thresholds (reports:configure). Audited. */
export async function PUT(request: NextRequest) {
  const access = await requireReportAccess({ configure: true })
  if (!access.ok) return access.response
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return NextResponse.json({ error: first?.message ?? "Invalid settings" }, { status: 422 })
  }
  const before = await getReportSettings()
  await prisma.reportSettings.upsert({
    where: { id: "default" },
    create: { id: "default", ...parsed.data, updatedById: access.userId },
    update: { ...parsed.data, updatedById: access.userId },
  })
  await logAuditAction({
    userId: String(access.userId),
    action: "UPDATE",
    entityType: "ReportSettings",
    entityId: "default",
    oldValues: JSON.stringify(before),
    newValues: JSON.stringify(parsed.data),
  })
  return NextResponse.json({ settings: parsed.data })
}
