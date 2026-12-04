/**
 * Reporting periods, with boundaries in the agency's timezone (IST by default; set
 * REPORT_TZ_OFFSET_MINUTES for another fixed offset). Every report resolves its dates
 * here, so "this month" means the same instant everywhere.
 */
import type { Period } from "./metrics"

export const REPORT_TZ_OFFSET_MINUTES = Number(process.env.REPORT_TZ_OFFSET_MINUTES ?? 330)

export const PERIOD_PRESETS = [
  "today",
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "this_quarter",
  "last_quarter",
  "custom",
] as const
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]

export interface ResolvedPeriod extends Period {
  preset: PeriodPreset
  label: string
  /** The period of equal kind immediately before, for change-over-time. */
  previous: Period
  /** Trend bucket size suited to the length. */
  unit: "day" | "week" | "month"
}

const DAY = 86_400_000
const off = REPORT_TZ_OFFSET_MINUTES * 60_000
/** Agency-local calendar parts of an instant. */
const local = (d: Date) => new Date(d.getTime() + off)
/** The instant of agency-local midnight for y/m/d (month 0-based, may overflow). */
const at = (y: number, m: number, day: number) => new Date(Date.UTC(y, m, day) - off)

const fmt = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(local(d))

export function resolvePeriod(preset: string | null, fromStr?: string | null, toStr?: string | null, now = new Date()): ResolvedPeriod {
  const p = (PERIOD_PRESETS as readonly string[]).includes(preset ?? "") ? (preset as PeriodPreset) : "this_month"
  const l = local(now)
  const y = l.getUTCFullYear(), m = l.getUTCMonth(), dd = l.getUTCDate()
  const dow = (l.getUTCDay() + 6) % 7 // Monday = 0
  const q = Math.floor(m / 3) * 3

  let from: Date, to: Date, previous: Period
  switch (p) {
    case "today":
      from = at(y, m, dd); to = at(y, m, dd + 1); previous = { from: at(y, m, dd - 1), to: from }; break
    case "this_week":
      from = at(y, m, dd - dow); to = at(y, m, dd - dow + 7); previous = { from: at(y, m, dd - dow - 7), to: from }; break
    case "last_week":
      from = at(y, m, dd - dow - 7); to = at(y, m, dd - dow); previous = { from: at(y, m, dd - dow - 14), to: from }; break
    case "last_month":
      from = at(y, m - 1, 1); to = at(y, m, 1); previous = { from: at(y, m - 2, 1), to: from }; break
    case "this_quarter":
      from = at(y, q, 1); to = at(y, q + 3, 1); previous = { from: at(y, q - 3, 1), to: from }; break
    case "last_quarter":
      from = at(y, q - 3, 1); to = at(y, q, 1); previous = { from: at(y, q - 6, 1), to: from }; break
    case "custom": {
      const parse = (s?: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").map(Number) : null)
      const a = parse(fromStr), b = parse(toStr)
      if (a && b) {
        from = at(a[0], a[1] - 1, a[2])
        to = at(b[0], b[1] - 1, b[2] + 1) // inclusive end date
        if (to <= from) to = new Date(from.getTime() + DAY)
        const len = to.getTime() - from.getTime()
        previous = { from: new Date(from.getTime() - len), to: from }
        break
      }
      return resolvePeriod("this_month", null, null, now)
    }
    default:
      from = at(y, m, 1); to = at(y, m + 1, 1); previous = { from: at(y, m - 1, 1), to: from }
  }
  const days = (to.getTime() - from.getTime()) / DAY
  const last = new Date(to.getTime() - 1)
  return {
    preset: p,
    from,
    to,
    previous,
    unit: days <= 31 ? "day" : days <= 120 ? "week" : "month",
    label: days <= 1 ? fmt(from) : `${fmt(from)} – ${fmt(last)}`,
  }
}
