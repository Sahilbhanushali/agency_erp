import { type NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { paginated, parsePagination } from "@/lib/pagination"

export const dynamic = "force-dynamic"

/** GET — the delivery log: every send attempt, newest first, filterable, paged. */
export async function GET(request: NextRequest) {
  const auth = await requireCan("settings", "read")
  if (!auth.ok) return auth.response
  const sp = request.nextUrl.searchParams
  const paging = parsePagination(new URLSearchParams({ page: sp.get("page") ?? "1", pageSize: sp.get("pageSize") ?? "20" }))!
  const status = sp.get("status")
  const template = sp.get("template")
  const search = sp.get("search")?.trim()
  const where: Prisma.EmailLogWhereInput = {
    ...(status && ["SENT", "FAILED", "SKIPPED"].includes(status) ? { status } : {}),
    ...(template ? { templateKey: template } : {}),
    ...(search ? { OR: [{ toAddress: { contains: search } }, { subject: { contains: search } }] } : {}),
  }
  const since = new Date(Date.now() - 7 * 86_400_000)
  const [rows, total, week] = await Promise.all([
    prisma.emailLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: paging.skip,
      take: paging.take,
      select: { id: true, templateKey: true, toAddress: true, subject: true, fromAddress: true, senderSource: true, status: true, error: true, createdAt: true, entityType: true, entityId: true, actor: { select: { name: true } } },
    }),
    prisma.emailLog.count({ where }),
    prisma.emailLog.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: true }),
  ])
  return NextResponse.json({ ...paginated(rows, total, paging), lastWeek: Object.fromEntries(week.map((w) => [w.status, w._count])) })
}
