import { type NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { resetSenderCache } from "@/lib/mail/send"
import { resetSmtpCache } from "@/lib/smtp"

export const dynamic = "force-dynamic"

/**
 * POST — make this person's (verified) mailbox the organization's sender for system mail
 * and for people without a mailbox. Exactly one default: set and clear in one transaction.
 */
export async function POST(_request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const auth = await requireCan("settings", "update")
  if (!auth.ok) return auth.response
  const userId = Number((await context.params).userId)
  if (!Number.isInteger(userId) || userId <= 0) return NextResponse.json({ error: "Invalid user" }, { status: 422 })
  const row = await prisma.smtpDetails.findUnique({ where: { userId }, select: { id: true, isVerified: true, isActive: true, username: true } })
  if (!row) return NextResponse.json({ error: "This person has no mailbox" }, { status: 404 })
  if (!row.isVerified || !row.isActive) return NextResponse.json({ error: "Only a working, active mailbox can be the default. Verify it first." }, { status: 409 })
  await prisma.$transaction(
    async (tx) => {
      await tx.smtpDetails.updateMany({ where: { isOrgDefault: true, NOT: { id: row.id } }, data: { isOrgDefault: false } })
      await tx.smtpDetails.update({ where: { id: row.id }, data: { isOrgDefault: true } })
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  )
  await prisma.auditLog.create({ data: { userId: auth.userId, action: "EMAIL_DEFAULT_SENDER_SET", entityType: "SmtpDetails", entityId: String(row.id), newValues: JSON.stringify({ username: row.username }) } })
  resetSenderCache()
  resetSmtpCache()
  return NextResponse.json({ ok: true })
}
