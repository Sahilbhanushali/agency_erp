import { z } from "zod"

/**
 * Each person's own notification settings — the pure part, safe to import in the browser
 * (the database side is lib/notifications/preferences.ts).
 *
 * Nobody has to set anything: a missing row, or a missing key inside one, means today's behaviour (everything on, popup opens on load,
 * sound on), so adding a new category never silently turns it off for anyone.
 *
 * In-app notifications are filtered when they are READ (GET /api/notifications), not when
 * they are written, so the many places that create them stay untouched and turning a
 * category back on brings its unread items back. Email is filtered when it is SENT
 * (lib/mail/send.ts), and a skipped email is logged as SKIPPED with the reason.
 */

export const NOTIFICATION_CATEGORIES = [
  { id: "tasks", label: "Tasks", hint: "Assigned to you, status changes, overdue", inApp: true },
  { id: "approvals", label: "Posts & approvals", hint: "Submitted, approved, rejected, client decisions, scheduled, assigned", inApp: true },
  { id: "comments", label: "Comments & discussions", hint: "Comments, pinned feedback and discussion messages on posts", inApp: true },
  { id: "hr", label: "HR & payroll", hint: "Payslips and document verification", inApp: true },
  { id: "reports", label: "Daily reports", hint: "The end-of-day team report", inApp: false },
] as const
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]["id"]
export const CATEGORY_IDS = NOTIFICATION_CATEGORIES.map((c) => c.id) as [NotificationCategory, ...NotificationCategory[]]

/** always: opens on every page load and when something new arrives (the default). */
export const POPUP_MODES = ["always", "new", "off"] as const
export type PopupMode = (typeof POPUP_MODES)[number]

/** The two kinds of alert: something new, and something overdue or rejected. */
export const ALERT_KINDS = ["normal", "urgent"] as const
export type AlertKind = (typeof ALERT_KINDS)[number]

/**
 * Built-in tones, synthesised in the browser (components/layout/alert-sound.ts), plus
 * "custom": the person's own uploaded file for that kind. "chime" and "alarm" are the
 * sounds the app always played, and stay the defaults.
 */
export const ALERT_TONES = [
  { id: "chime", label: "Chime", hint: "Two bright notes" },
  { id: "alarm", label: "Alarm", hint: "Three loud bursts" },
  { id: "bell", label: "Bell", hint: "A ringing desk bell" },
  { id: "ping", label: "Ping", hint: "One short, high ping" },
  { id: "digital", label: "Digital", hint: "Quick watch beeps" },
  { id: "siren", label: "Siren", hint: "Rising and falling — hard to miss" },
  { id: "soft", label: "Soft", hint: "A gentle, quiet tone" },
  { id: "custom", label: "My own sound", hint: "A file you upload" },
] as const
export type AlertTone = (typeof ALERT_TONES)[number]["id"]
const TONE_IDS = ALERT_TONES.map((t) => t.id) as [AlertTone, ...AlertTone[]]

/** Limits for an uploaded sound: small, short, and a format every browser plays. */
export const CUSTOM_SOUND_MAX_BYTES = 1024 * 1024
export const CUSTOM_SOUND_MAX_SECONDS = 15
export const CUSTOM_SOUND_ACCEPT = "audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/webm,audio/mp4,audio/x-m4a,audio/aac,.mp3,.wav,.ogg,.webm,.m4a"

/** What the server knows about an uploaded sound — never the file itself. */
export interface CustomSoundInfo {
  name: string
  size: number
  /** Changes on every upload, so the browser never plays a stale cached copy. */
  version: string
}

const channel = z.object({ inApp: z.boolean(), email: z.boolean() }).strict()

export const preferencesSchema = z
  .object({
    categories: z.partialRecord(z.enum(CATEGORY_IDS), channel),
    popup: z.enum(POPUP_MODES),
    sound: z.boolean(),
    badges: z.boolean(),
    tones: z.object({ normal: z.enum(TONE_IDS), urgent: z.enum(TONE_IDS) }).partial().strict(),
    volume: z.number().int().min(0).max(100),
  })
  .strict()
export type NotificationPreferences = {
  categories: Record<NotificationCategory, { inApp: boolean; email: boolean }>
  popup: PopupMode
  sound: boolean
  badges: boolean
  tones: Record<AlertKind, AlertTone>
  /** 0–100. */
  volume: number
}

/** What GET/PATCH return: the settings plus which custom sounds exist (read-only). */
export type NotificationPreferencesView = NotificationPreferences & {
  customSounds: Partial<Record<AlertKind, CustomSoundInfo>>
}

/** A partial update: any subset of the fields above. */
export const preferencesPatchSchema = preferencesSchema.partial().strict()

export function defaultPreferences(): NotificationPreferences {
  return {
    categories: Object.fromEntries(CATEGORY_IDS.map((id) => [id, { inApp: true, email: true }])) as NotificationPreferences["categories"],
    popup: "always",
    sound: true,
    badges: true,
    tones: { normal: "chime", urgent: "alarm" },
    volume: 100,
  }
}

/** Stored JSON → full preferences. Anything unknown or malformed falls back to the default. */
export function withDefaults(stored: unknown): NotificationPreferences {
  const base = defaultPreferences()
  const parsed = preferencesPatchSchema.safeParse(stored)
  if (!parsed.success) return base
  const p = parsed.data
  return {
    categories: { ...base.categories, ...(p.categories ?? {}) },
    popup: p.popup ?? base.popup,
    sound: p.sound ?? base.sound,
    badges: p.badges ?? base.badges,
    tones: { ...base.tones, ...(p.tones ?? {}) },
    volume: p.volume ?? base.volume,
  }
}

