import nodemailer from "nodemailer"
import type { Transporter } from "nodemailer"
import { prisma } from "@/lib/prisma"
import { decryptSmtpPassword, formatFrom, htmlToText, resolveSmtp } from "@/lib/smtp"
import { renderEmail } from "./render"
import { templateByKey, type TemplateDef } from "./templates"
import { emailOptOuts } from "@/lib/notifications/preferences"

/**
 * Sending app email: one place that decides WHICH mailbox sends, WHAT it says, and
 * records what happened.
 *
 * Sender, in order:
 *   1. the person who caused the email (the actor) — their own verified mailbox, so a
 *      task Priya assigns arrives from Priya and replies reach her;
 *   2. the organization's default mailbox (Settings → Email);
 *   3. the SMTP_* environment fallback.
 * A mailbox the provider rejects is skipped (and its error saved for settings to show),
 * so one wrong password never stops mail. System mail with no actor (reminders, password
 * resets) starts at 2.
 *
 * Copy: an admin's edited template if one is saved and enabled, else the built-in
 * default (lib/mail/templates.ts). A disabled template sends nothing and logs SKIPPED.
 */

export const ORGANIZATION_NAME = process.env.NEXT_PUBLIC_APP_NAME || "itsmeDezino"

export const appUrl = (path: string) => {
  const base = (process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000").replace(/\/$/, "")
  return `${base}${path.startsWith("/") ? path : `/${path}`}`
}

interface Sender {
  transporter: Transporter
  mailbox: string
  name: string
  source: string
  smtpId?: number
}

const cache = new Map<string, { sender: Sender | null; at: number }>()
const TTL = 5 * 60_000

/** Forget cached transports, e.g. after a mailbox is saved or verified. */
export function resetSenderCache() {
  cache.clear()
}

async function mailboxSender(where: { userId: number } | { isOrgDefault: true }, label: string): Promise<Sender | null> {
  const key = JSON.stringify(where)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.sender
  const row = await prisma.smtpDetails.findFirst({
    where: { ...where, isActive: true, isVerified: true },
    orderBy: { updatedAt: "desc" },
    select: { id: true, host: true, port: true, username: true, password: true, encryption: true, fromName: true, user: { select: { name: true } } },
  })
  let sender: Sender | null = null
  if (row?.host && row.username && row.password) {
    sender = {
      transporter: nodemailer.createTransport({
        host: row.host,
        port: row.port,
        secure: row.encryption === "SSL" || row.port === 465,
        auth: { user: row.username, pass: decryptSmtpPassword(row.password) },
        ...(row.encryption === "TLS" ? { requireTLS: true } : {}),
      }),
      mailbox: row.username,
      name: row.fromName || ("userId" in where ? `${row.user.name} — ${ORGANIZATION_NAME}` : ORGANIZATION_NAME),
      source: label,
      smtpId: row.id,
    }
  }
  cache.set(key, { sender, at: Date.now() })
  return sender
}

async function senders(actorId?: number | null): Promise<Sender[]> {
  const list: Sender[] = []
  if (actorId) {
    const own = await mailboxSender({ userId: actorId }, `user:${actorId}`)
    if (own) list.push(own)
  }
  const org = await mailboxSender({ isOrgDefault: true }, "org")
  if (org && !list.some((s) => s.smtpId === org.smtpId)) list.push(org)
  // Last resort: the existing resolver (legacy saved setting, then SMTP_* env).
  try {
    const fallback = await resolveSmtp()
    list.push({ transporter: fallback.transporter, mailbox: fallback.fromMailbox, name: ORGANIZATION_NAME, source: fallback.source.startsWith("settings") ? "settings" : "env" })
  } catch {
    /* nothing else configured */
  }
  return list
}

async function copyFor(def: TemplateDef) {
  const saved = await prisma.emailTemplate.findUnique({ where: { key: def.key }, select: { subject: true, body: true, enabled: true } })
  return saved ? { subject: saved.subject, body: saved.body, enabled: saved.enabled } : { subject: def.subject, body: def.body, enabled: true }
}

export interface Recipient {
  email: string | null | undefined
  name?: string | null
}

export interface SendTemplateInput {
  key: string
  to: Recipient[]
  /** Shared values; `recipientName` is filled per recipient from `to[].name`. */
  vars: Record<string, string | number | null | undefined>
  actorId?: number | null
  entity?: { type: string; id: string }
  /** Rethrow when nothing could be sent (invites, resets report it to the user). */
  throwOnFailure?: boolean
  /** Copy to use instead of the saved/default one (settings "send test"). */
  overrideCopy?: { subject: string; body: string }
  /** Extra addresses copied on every message (e.g. HR on a payslip). */
  cc?: string[]
  /** Files built by the app (e.g. a payslip PDF). */
  attachments?: { filename: string; content: Buffer | string; contentType?: string }[]
}

export interface SendResult {
  sent: number
  failed: number
  skipped: number
  errors: string[]
}

const firstName = (name?: string | null) => (name ?? "").trim().split(/\s+/)[0] || "there"

/** Send one template to each recipient separately (personalised greeting), logging each. */
export async function sendTemplate(input: SendTemplateInput): Promise<SendResult> {
  const def = templateByKey(input.key)
  if (!def) throw new Error(`Unknown email template: ${input.key}`)
  const result: SendResult = { sent: 0, failed: 0, skipped: 0, errors: [] }
  const copy = input.overrideCopy ? { ...input.overrideCopy, enabled: true } : await copyFor(def)
  const unique = input.to.filter((r, i, all) => r.email && all.findIndex((x) => x.email?.toLowerCase() === r.email?.toLowerCase()) === i)
  // People who turned this kind of email off in their notification settings. A test send
  // from settings (overrideCopy) always goes.
  const optedOut = input.overrideCopy ? new Set<string>() : await emailOptOuts(def.key, unique.map((r) => r.email!))
  // Deactivated people get no mail from the app. Addresses that are not app users (a
  // client, a shared inbox) are unaffected.
  const deactivated = new Set(
    unique.length
      ? (await prisma.user.findMany({ where: { email: { in: unique.map((r) => r.email!) }, isActive: false }, select: { email: true } })).map((u) => u.email.toLowerCase())
      : [],
  )
  const recipients = unique.filter((r) => !optedOut.has(r.email!.toLowerCase()) && !deactivated.has(r.email!.toLowerCase()))
  const log = (data: { toAddress: string; subject: string; status: string; error?: string | null; fromAddress?: string | null; senderSource?: string | null; messageId?: string | null }) =>
    prisma.emailLog
      .create({ data: { ...data, templateKey: def.key, actorId: input.actorId ?? null, entityType: input.entity?.type ?? null, entityId: input.entity?.id ?? null } })
      .catch((e) => console.error("[mail] could not write email log", e))

  for (const r of unique) {
    if (!deactivated.has(r.email!.toLowerCase())) continue
    const { subject } = renderEmail(def, copy, { ...input.vars, recipientName: firstName(r.name) }, { organizationName: ORGANIZATION_NAME })
    await log({ toAddress: r.email!, subject, status: "SKIPPED", error: "Recipient's account is deactivated" })
    result.skipped++
  }
  for (const r of unique) {
    if (deactivated.has(r.email!.toLowerCase()) || !optedOut.has(r.email!.toLowerCase())) continue
    const { subject } = renderEmail(def, copy, { ...input.vars, recipientName: firstName(r.name) }, { organizationName: ORGANIZATION_NAME })
    await log({ toAddress: r.email!, subject, status: "SKIPPED", error: "Turned off in the recipient's notification settings" })
    result.skipped++
  }

  if (!copy.enabled) {
    // Logged with the subject it would have had, so the log says which item it was about.
    for (const r of recipients) {
      const { subject } = renderEmail(def, copy, { ...input.vars, recipientName: firstName(r.name) }, { organizationName: ORGANIZATION_NAME })
      await log({ toAddress: r.email!, subject, status: "SKIPPED", error: "Template turned off in settings" })
    }
    result.skipped += recipients.length
    return result
  }

  const available = await senders(input.actorId)
  for (const r of recipients) {
    const { subject, html } = renderEmail(def, copy, { ...input.vars, recipientName: firstName(r.name) }, { organizationName: ORGANIZATION_NAME })
    if (available.length === 0) {
      const error = "No working mailbox: add one in Settings → Email, or set SMTP_* in the environment."
      await log({ toAddress: r.email!, subject, status: "FAILED", error })
      result.failed++
      result.errors.push(error)
      continue
    }
    let delivered = false
    const tried: string[] = []
    for (const s of available) {
      try {
        const info = await s.transporter.sendMail({
          from: formatFrom(s.mailbox, s.name),
          to: r.name ? `"${r.name.replace(/"/g, "")}" <${r.email}>` : r.email!,
          subject,
          html,
          text: htmlToText(html),
          headers: { "Auto-Submitted": "auto-generated", "X-App-Template": def.key },
          ...(input.cc?.length ? { cc: input.cc.join(", ") } : {}),
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
        })
        await log({ toAddress: r.email!, subject, status: "SENT", fromAddress: s.mailbox, senderSource: s.source, messageId: info.messageId ?? null })
        delivered = true
        break
      } catch (error) {
        const message = error instanceof Error ? error.message.split("\n")[0] : String(error)
        tried.push(`${s.source}: ${message}`)
        // A mailbox the provider refuses is recorded and not retried for a while.
        if (s.smtpId) {
          await prisma.smtpDetails.update({ where: { id: s.smtpId }, data: { lastError: message } }).catch(() => {})
          for (const [k, v] of cache) if (v.sender?.smtpId === s.smtpId) cache.set(k, { sender: null, at: Date.now() })
        }
      }
    }
    if (delivered) result.sent++
    else {
      result.failed++
      const error = tried.join(" | ")
      result.errors.push(error)
      await log({ toAddress: r.email!, subject, status: "FAILED", error })
    }
  }
  if (input.throwOnFailure && result.sent === 0 && recipients.length > 0) {
    throw new Error(result.errors[0] ?? "Email could not be sent")
  }
  return result
}

/** Recipients from user ids: active users with an email, minus the actor. */
export async function usersAsRecipients(userIds: (number | null | undefined)[], exclude?: number | null): Promise<Recipient[]> {
  const ids = [...new Set(userIds.filter((id): id is number => !!id && id !== exclude))]
  if (!ids.length) return []
  const users = await prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { email: true, name: true } })
  return users.map((u) => ({ email: u.email, name: u.name }))
}

/** Fire and forget for request handlers: never fails the request, errors go to the log. */
export function sendTemplateInBackground(input: SendTemplateInput) {
  void sendTemplate(input).catch((error) => console.error(`[mail] ${input.key} failed:`, error))
}
