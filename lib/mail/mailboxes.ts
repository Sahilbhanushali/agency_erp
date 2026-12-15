import nodemailer from "nodemailer"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { decryptSmtpPassword, resetSmtpCache, sealSmtpPassword } from "@/lib/smtp"
import { resetSenderCache } from "./send"

/** Common providers, so an admin enters only the address and password. */
export const MAIL_PRESETS = {
  hostinger: { label: "Hostinger", host: "smtp.hostinger.com", port: 465, encryption: "SSL" as const },
  gmail: { label: "Google Workspace / Gmail (app password)", host: "smtp.gmail.com", port: 465, encryption: "SSL" as const },
  outlook: { label: "Microsoft 365", host: "smtp.office365.com", port: 587, encryption: "TLS" as const },
  zoho: { label: "Zoho Mail", host: "smtp.zoho.in", port: 465, encryption: "SSL" as const },
}

export const mailboxSchema = z.object({
  host: z.string().trim().min(3, "Enter the SMTP server").max(255).regex(/^[a-z0-9.-]+$/i, "Use the server name only, e.g. smtp.hostinger.com"),
  port: z.coerce.number().int().min(1).max(65535),
  encryption: z.enum(["SSL", "TLS", "NONE"]),
  username: z.string().trim().email("The mailbox login is its full email address").max(255),
  /** Required for a new mailbox; omitted to keep the saved one. */
  password: z.string().min(1).max(500).optional(),
  fromName: z.string().trim().max(120).optional().nullable().transform((v) => v || null),
  isActive: z.boolean().default(true),
})
export type MailboxInput = z.infer<typeof mailboxSchema>

/** A real SMTP login (no message sent). Returns the provider's own words on failure. */
export async function checkMailbox(m: { host: string; port: number; encryption: string; username: string; password: string }) {
  const transporter = nodemailer.createTransport({
    host: m.host,
    port: m.port,
    secure: m.encryption === "SSL" || m.port === 465,
    auth: { user: m.username, pass: m.password },
    ...(m.encryption === "TLS" ? { requireTLS: true } : {}),
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
  })
  try {
    await transporter.verify()
    return { ok: true as const }
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message.split("\n")[0] : String(error) }
  } finally {
    transporter.close()
  }
}

/** Save a person's mailbox and verify it immediately; the result is stored either way. */
export async function saveMailbox(userId: number, input: MailboxInput) {
  const existing = await prisma.smtpDetails.findUnique({ where: { userId }, select: { password: true } })
  if (!existing && !input.password) return { ok: false as const, status: 422, error: "Enter the mailbox password." }
  const plain = input.password ?? decryptSmtpPassword(existing!.password)
  const check = await checkMailbox({ ...input, password: plain })
  const data = {
    host: input.host,
    port: input.port,
    encryption: input.encryption,
    username: input.username,
    fromName: input.fromName,
    isActive: input.isActive,
    isVerified: check.ok,
    lastVerifiedAt: check.ok ? new Date() : null,
    lastError: check.ok ? null : check.error,
    ...(input.password ? { password: sealSmtpPassword(input.password) } : {}),
  }
  const saved = existing
    ? await prisma.smtpDetails.update({ where: { userId }, data, select: { id: true } })
    : await prisma.smtpDetails.create({ data: { ...data, userId, password: sealSmtpPassword(plain) }, select: { id: true } })
  resetSenderCache()
  resetSmtpCache()
  return { ok: true as const, id: saved.id, verified: check.ok, error: check.ok ? null : check.error }
}

export async function reverifyMailbox(userId: number) {
  const row = await prisma.smtpDetails.findUnique({ where: { userId } })
  if (!row) return null
  const check = await checkMailbox({ host: row.host, port: row.port, encryption: row.encryption, username: row.username, password: decryptSmtpPassword(row.password) })
  await prisma.smtpDetails.update({
    where: { userId },
    data: { isVerified: check.ok, lastVerifiedAt: check.ok ? new Date() : row.lastVerifiedAt, lastError: check.ok ? null : check.error },
  })
  resetSenderCache()
  resetSmtpCache()
  return check
}

/** What the settings page may see about a mailbox: never the password. */
export const MAILBOX_PUBLIC = {
  id: true, host: true, port: true, encryption: true, username: true, fromName: true,
  isActive: true, isVerified: true, isOrgDefault: true, lastVerifiedAt: true, lastError: true, updatedAt: true,
} as const
