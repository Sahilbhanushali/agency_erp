import { type NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { paginated, parsePagination } from "@/lib/pagination"
import { MAILBOX_PUBLIC, MAIL_PRESETS } from "@/lib/mail/mailboxes"

export const dynamic = "force-dynamic"

/**
 * GET /api/settings/email/mailboxes?page=&search=&state=all|configured|missing|failing
 * Every active person with their mailbox status, plus the organization default and
 * whether the SMTP_* environment fallback is set. Passwords are never returned.
 */
export async function GET(request: NextRequest) {
  const auth = await requireCan("settings", "read")
  if (!auth.ok) return auth.response
  const sp = request.nextUrl.searchParams
  const paging = parsePagination(new URLSearchParams({ page: sp.get("page") ?? "1", pageSize: sp.get("pageSize") ?? "20" }))!
  const search = sp.get("search")?.trim()
  const state = sp.get("state") ?? "all"
  const where: Prisma.UserWhereInput = {
    isActive: true,
    ...(search ? { OR: [{ name: { contains: search } }, { email: { contains: search } }] } : {}),
    ...(state === "configured" ? { smtpDetails: { is: { isVerified: true } } } : {}),
    ...(state === "missing" ? { smtpDetails: { is: null } } : {}),
    ...(state === "failing" ? { smtpDetails: { is: { isVerified: false } } } : {}),
  }
  try {
    const [users, total, configured, failing, orgDefault] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { name: "asc" },
        skip: paging.skip,
        take: paging.take,
        select: { id: true, name: true, email: true, avatar: true, designation: true, role: { select: { name: true } }, smtpDetails: { select: MAILBOX_PUBLIC } },
      }),
      prisma.user.count({ where }),
      prisma.smtpDetails.count({ where: { isVerified: true, isActive: true, user: { isActive: true } } }),
      prisma.smtpDetails.count({ where: { isVerified: false, user: { isActive: true } } }),
      prisma.smtpDetails.findFirst({ where: { isOrgDefault: true }, select: { ...MAILBOX_PUBLIC, user: { select: { id: true, name: true } } } }),
    ])
    return NextResponse.json({
      ...paginated(users, total, paging),
      summary: { configured, failing, activeUsers: await prisma.user.count({ where: { isActive: true } }) },
      orgDefault,
      env: { configured: !!(process.env.SMTP_HOST && process.env.SMTP_USER && (process.env.SMTP_PASS || process.env.SMTP_PASSWORD)), host: process.env.SMTP_HOST || null, user: process.env.SMTP_USER || null },
      presets: MAIL_PRESETS,
    })
  } catch (error) {
    console.error("[settings/email/mailboxes] failed:", error)
    return NextResponse.json({ error: "Could not load mailboxes" }, { status: 500 })
  }
}
