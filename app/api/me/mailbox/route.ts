import { type NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { requireSession } from "@/lib/api-auth"
import { VaultError } from "@/lib/credentials/vault"
import { MAILBOX_PUBLIC, MAIL_PRESETS, mailboxSchema, saveMailbox } from "@/lib/mail/mailboxes"
import { resetSenderCache } from "@/lib/mail/send"
import { resetSmtpCache } from "@/lib/smtp"

export const dynamic = "force-dynamic"

/**
 * The signed-in person's own sending mailbox (Profile → My mailbox). Anyone may manage
 * their own — so an admin never needs to know employees' passwords — and only their own.
 * The organization default is chosen by admins in Settings → Email.
 */
export async function GET() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const [mailbox, me] = await Promise.all([
    prisma.smtpDetails.findUnique({ where: { userId: auth.userId }, select: MAILBOX_PUBLIC }),
    prisma.user.findUnique({ where: { id: auth.userId }, select: { email: true, name: true } }),
  ])
  return NextResponse.json({ mailbox, me, presets: MAIL_PRESETS })
}

export async function PUT(request: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const parsed = mailboxSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid mailbox", details: parsed.error.flatten().fieldErrors }, { status: 422 })
  }
  try {
    const result = await saveMailbox(auth.userId, parsed.data)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    await prisma.auditLog.create({
      data: { userId: auth.userId, action: "EMAIL_MAILBOX_SAVED", entityType: "SmtpDetails", entityId: String(result.id), newValues: JSON.stringify({ forUserId: auth.userId, self: true, host: parsed.data.host, username: parsed.data.username, verified: result.verified }) },
    })
    const mailbox = await prisma.smtpDetails.findUnique({ where: { userId: auth.userId }, select: MAILBOX_PUBLIC })
    return NextResponse.json({ mailbox, verified: result.verified, error: result.error })
  } catch (error) {
    console.error("[me/mailbox] save failed:", error)
    if (error instanceof VaultError) {
      return NextResponse.json({ error: "Mailbox passwords can't be stored yet: the server's CREDENTIALS_ENCRYPTION_KEY is not set. Tell your administrator." }, { status: 503 })
    }
    return NextResponse.json({ error: "Could not save your mailbox" }, { status: 500 })
  }
}

export async function DELETE() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const row = await prisma.smtpDetails.findUnique({ where: { userId: auth.userId }, select: { id: true, username: true, isOrgDefault: true } })
  if (!row) return NextResponse.json({ error: "You have no mailbox saved" }, { status: 404 })
  if (row.isOrgDefault) {
    return NextResponse.json({ error: "This is the organization's default mailbox. Ask an admin to choose another default first." }, { status: 409 })
  }
  await prisma.smtpDetails.delete({ where: { userId: auth.userId } })
  await prisma.auditLog.create({ data: { userId: auth.userId, action: "EMAIL_MAILBOX_REMOVED", entityType: "SmtpDetails", entityId: String(row.id), oldValues: JSON.stringify({ self: true, username: row.username }) } })
  resetSenderCache()
  resetSmtpCache()
  return NextResponse.json({ ok: true })
}
