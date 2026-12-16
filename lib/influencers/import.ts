/**
 * Turning an influencer spreadsheet (CSV, or a Google Sheet's CSV export) into clean rows.
 * Pure: no database, no network — so it is unit-tested (import.test.ts) and the same
 * code builds the preview and the real import.
 *
 * The agency's sheet is hand-kept, so this is deliberately forgiving: "54.8k" followers,
 * "-" for unknown, dashes as filler, a "Budget" column that actually holds outreach
 * status, rates and notes. Nothing a person typed is thrown away: whatever cannot be
 * placed in a field is kept in the notes.
 */

export type ImportStatus = "NOT_APPROACHED" | "CONTACTED" | "NO_RESPONSE" | "IN_TALKS" | "ONBOARDED" | "NOT_SUITABLE"
export type ImportFit = "YES" | "MAYBE" | "NO"

export interface InfluencerRow {
  name: string
  handle: string | null
  instagramUrl: string | null
  followers: number | null
  phone: string | null
  email: string | null
  location: string | null
  niches: string | null
  realEstateFit: ImportFit | null
  status: ImportStatus | null
  rateNote: string | null
  notes: string | null
}

export interface ParsedRow {
  line: number
  row: InfluencerRow | null
  error?: string
}

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let field = ""
  let row: string[] = []
  let quoted = false
  const src = text.replace(/^﻿/, "")
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ",") { row.push(field); field = "" }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++
      row.push(field); rows.push(row); row = []; field = ""
    } else field += c
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row) }
  return rows.filter((r) => r.some((v) => v.trim() !== ""))
}

/** A cell with no real content: empty, "-", "----", "n/a". */
const blank = (v: string | undefined) => !v || /^[\s\-–—_.]*$/.test(v) || /^(n\/?a|na|nil|none)$/i.test(v.trim())
const clean = (v: string | undefined, max: number) => (blank(v) ? null : v!.replace(/\s+/g, " ").trim().slice(0, max))

/** "54.8k" → 54800, "1.2M" → 1200000, "12,345" → 12345. */
export function parseFollowers(value: string | undefined): number | null {
  if (blank(value)) return null
  const m = value!.replace(/,/g, "").trim().match(/^(\d+(?:\.\d+)?)\s*([kKmM]|lakh|lac|L)?\+?$/)
  if (!m) return null
  const n = Number(m[1])
  const unit = (m[2] ?? "").toLowerCase()
  const mult = unit === "k" ? 1_000 : unit === "m" ? 1_000_000 : unit === "lakh" || unit === "lac" || unit === "l" ? 100_000 : 1
  const out = Math.round(n * mult)
  return Number.isFinite(out) && out <= 2_000_000_000 ? out : null
}

const RESERVED = new Set(["p", "reel", "reels", "stories", "explore", "accounts", "tv", "direct"])

/** "https://www.instagram.com/some.name_/?igsh=…" or "@some.name" → "some.name_". */
export function handleFromInstagram(value: string | undefined): string | null {
  if (blank(value)) return null
  const v = value!.trim()
  const url = v.match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i)
  const handle = url ? url[1] : v.replace(/^@/, "")
  if (!/^[A-Za-z0-9._]{1,30}$/.test(handle) || RESERVED.has(handle.toLowerCase())) return null
  return handle.toLowerCase()
}

export function normalisePhone(value: string | undefined): string | null {
  if (blank(value)) return null
  const digits = value!.replace(/[^\d+]/g, "")
  return digits.replace(/\D/g, "").length >= 7 ? digits.slice(0, 20) : null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** The sheet's "Potential to be in Real estate reel" column. */
export function parseFit(value: string | undefined): ImportFit | null {
  const v = (value ?? "").trim().toLowerCase()
  if (v === "yes" || v === "y") return "YES"
  if (v === "no" || v === "n") return "NO"
  if (v === "maybe") return "MAYBE"
  return null
}

/**
 * The "Budget" column holds outreach status ("No Response", "In talks…"), rates
 * ("12K For Full day") and remarks. Returns what it could recognise; the original text
 * always goes to the notes as well, so nothing is lost.
 */
export function readBudgetCell(value: string | undefined): { status: ImportStatus | null; rateNote: string | null } {
  if (blank(value)) return { status: null, rateNote: null }
  const v = value!.trim()
  const lower = v.toLowerCase()
  let status: ImportStatus | null = null
  if (/not\s+appro[a-z]*ed/.test(lower)) status = "NOT_APPROACHED"
  else if (/no\s+response/.test(lower)) status = "NO_RESPONSE"
  else if (/not\s+suitable/.test(lower)) status = "NOT_SUITABLE"
  else if (/in\s+talks/.test(lower)) status = "IN_TALKS"
  else if (/requested|contacted|approached|dm(ed)?\b/.test(lower)) status = "CONTACTED"
  const money = /(₹|rs\.?|inr)?\s*\d+(\.\d+)?\s*(k|l|lakh|000)\b/i.test(v) || /₹\s*\d/.test(v)
  return { status: status ?? (money ? "IN_TALKS" : null), rateNote: money ? v.replace(/\s+/g, " ").slice(0, 300) : null }
}

type Column = keyof Omit<InfluencerRow, "handle" | "status" | "rateNote" | "notes"> | "budget" | "notes"

/** Which field each header means. Unknown columns are kept in the notes. */
export function mapHeaders(headers: string[]): (Column | null)[] {
  return headers.map((raw, i) => {
    const h = raw.trim().toLowerCase()
    if (!h && i === 0) return "name"
    if (/^(name|influencer|creator|full name)/.test(h)) return "name"
    if (/follower/.test(h)) return "followers"
    if (/insta|profile|link|handle/.test(h)) return "instagramUrl"
    if (/phone|mobile|whats ?app|contact no/.test(h)) return "phone"
    if (/e-?mail/.test(h)) return "email"
    if (/location|city|based/.test(h)) return "location"
    if (/niche|categor/.test(h)) return "niches"
    if (/real ?estate|potential|fit/.test(h)) return "realEstateFit"
    if (/budget|rate|status|outreach/.test(h)) return "budget"
    if (/note|remark|comment/.test(h)) return "notes"
    return null
  })
}

/** Rows from a sheet: the first non-empty row is the header. */
export function parseInfluencerSheet(text: string): { rows: ParsedRow[]; unmapped: string[] } {
  const grid = parseCsv(text)
  if (grid.length === 0) return { rows: [], unmapped: [] }
  const headers = grid[0]
  const map = mapHeaders(headers)
  if (!map.includes("name")) throw new Error("No name column found. The first column (or one titled Name) must hold the influencer's name.")
  const unmapped = headers.filter((h, i) => !map[i] && h.trim())

  const rows = grid.slice(1).map((cells, idx): ParsedRow => {
    const line = idx + 2
    const get = (col: Column) => { const i = map.indexOf(col); return i >= 0 ? cells[i] : undefined }
    const name = clean(get("name"), 160)
    const instagramRaw = get("instagramUrl")
    const handle = handleFromInstagram(instagramRaw)
    if (!name && !handle) return { line, row: null, error: "No name or Instagram profile" }

    const budget = get("budget")
    const { status, rateNote } = readBudgetCell(budget)
    let location = clean(get("location"), 120)
    const extra: string[] = []
    // A phone number or contact typed into the location column is a note, not a place.
    if (location && (/\d{6,}/.test(location) || /@|whats ?app|manager/i.test(location))) { extra.push(`Contact info: ${location}`); location = null }
    const emailRaw = clean(get("email"), 191)
    const email = emailRaw && EMAIL.test(emailRaw) ? emailRaw.toLowerCase() : null
    if (emailRaw && !email) extra.push(`Email (as written): ${emailRaw}`)
    const fitRaw = clean(get("realEstateFit"), 200)
    const fit = parseFit(fitRaw ?? undefined)
    if (fitRaw && !fit) extra.push(`Real-estate fit: ${fitRaw}`)
    if (!blank(budget)) extra.push(`From sheet: ${budget!.replace(/\s+/g, " ").trim()}`)
    if (!blank(get("notes"))) extra.push(get("notes")!.trim())
    headers.forEach((h, i) => { if (!map[i] && !blank(cells[i])) extra.push(`${h.trim()}: ${cells[i].trim()}`) })

    return {
      line,
      row: {
        name: name ?? `@${handle}`,
        handle,
        instagramUrl: handle ? `https://www.instagram.com/${handle}/` : null,
        followers: parseFollowers(get("followers")),
        phone: normalisePhone(get("phone")),
        email,
        location,
        niches: clean(get("niches"), 300),
        realEstateFit: fit,
        status,
        rateNote,
        notes: extra.length ? extra.join("\n").slice(0, 5_000) : null,
      },
    }
  })
  return { rows, unmapped }
}

/** Only Google Sheets links, turned into their CSV export URL — never an arbitrary URL. */
export function googleSheetCsvUrl(link: string): string | null {
  let url: URL
  try { url = new URL(link.trim()) } catch { return null }
  if (url.protocol !== "https:" || url.hostname !== "docs.google.com") return null
  const id = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})/)?.[1]
  if (!id) return null
  const gid = (url.hash.match(/gid=(\d+)/) ?? url.search.match(/gid=(\d+)/))?.[1] ?? "0"
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`
}
