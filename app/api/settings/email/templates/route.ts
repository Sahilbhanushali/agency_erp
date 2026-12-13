import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { TEMPLATES } from "@/lib/mail/templates"

export const dynamic = "force-dynamic"

/** GET — every email the app sends: its definition, default copy and any saved edit. */
export async function GET() {
  const auth = await requireCan("settings", "read")
  if (!auth.ok) return auth.response
  const saved = await prisma.emailTemplate.findMany({ select: { key: true, subject: true, body: true, enabled: true, updatedAt: true, updatedBy: { select: { name: true } } } })
  const byKey = new Map(saved.map((s) => [s.key, s]))
  const lastSent = await prisma.emailLog.groupBy({ by: ["templateKey", "status"], _count: true, _max: { createdAt: true } })
  return NextResponse.json({
    templates: TEMPLATES.map((t) => ({
      ...t,
      saved: byKey.get(t.key) ?? null,
      stats: lastSent.filter((l) => l.templateKey === t.key).map((l) => ({ status: l.status, count: l._count, last: l._max.createdAt })),
    })),
  })
}
