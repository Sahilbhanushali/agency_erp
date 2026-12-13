import { type NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { mailboxSchema, saveMailbox, MAILBOX_PUBLIC } from "@/lib/mail/mailboxes"
import { resetSenderCache } from "@/lib/mail/send"
import { resetSmtpCache } from "@/lib/smtp"
import { VaultError } from "@/lib/credentials/vault"

export const dynamic = "force-dynamic"

const idOf = async (context: { params: Promise<{ userId: string }> }) => {
  const id = Number((await context.params).userId)
  return Number.isInteger(id) && id > 0 ? id : null
}

/** PUT — create or update a person's mailbox; it is verified (real login) on save. */
export async function PUT(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const auth = await requireCan("settings", "update")
  if (!auth.ok) return auth.response
  const userId = await idOf(context)
  if (!userId) return NextResponse.json({ error: "Invalid user" }, { status: 422 })
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } })
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 })
  const parsed = mailboxSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid mailbox", details: parsed.error.flatten().fieldErrors }, { status: 422 })
  }
  try {
    const result = await saveMailbox(userId, parsed.data)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    await prisma.auditLog.create({
      data: { userId: auth.userId, action: "EMAIL_MAILBOX_SAVED", entityType: "SmtpDetails", entityId: String(result.id), newValues: JSON.stringify({ forUserId: userId, host: parsed.data.host, username: parsed.data.username, verified: result.verified }) },
    })
    const mailbox = await prisma.smtpDetails.findUnique({ where: { userId }, select: MAILBOX_PUBLIC })
    return NextResponse.json({ mailbox, verified: result.verified, error: result.error })
  } catch (error) {
    console.error("[settings/email/mailbox] save failed:", error)
    if (error instanceof VaultError) {
      // A server configuration problem, not the admin's input — say exactly what to fix.
      return NextResponse.json({ error: "Mailbox passwords can't be stored: the server's CREDENTIALS_ENCRYPTION_KEY is not set. Ask whoever runs the server to add it (see .env.example)." }, { status: 503 })
    }
    return NextResponse.json({ error: "Could not save the mailbox" }, { status: 500 })
  }
}

/** DELETE — remove a person's mailbox; their mail then goes from the organization's. */
export async function DELETE(_request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const auth = await requireCan("settings", "update")
  if (!auth.ok) return auth.response
  const userId = await idOf(context)
  if (!userId) return NextResponse.json({ error: "Invalid user" }, { status: 422 })
  const row = await prisma.smtpDetails.findUnique({ where: { userId }, select: { id: true, username: true } })
  if (!row) return NextResponse.json({ error: "No mailbox to remove" }, { status: 404 })
  await prisma.smtpDetails.delete({ where: { userId } })
  await prisma.auditLog.create({ data: { userId: auth.userId, action: "EMAIL_MAILBOX_REMOVED", entityType: "SmtpDetails", entityId: String(row.id), oldValues: JSON.stringify({ forUserId: userId, username: row.username }) } })
  resetSenderCache()
  resetSmtpCache()
  return NextResponse.json({ ok: true })
}
