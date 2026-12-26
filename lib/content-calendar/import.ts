import ExcelJS from "exceljs"
import { parseFormat, splitTitleAndLinks, unresolvedBrackets, type PlanFormat } from "./schema"

/**
 * Reads a pre-planned content calendar workbook (.xlsx — what Google Sheets downloads as
 * Microsoft Excel) into plan rows, rules, sources and ideas. Nothing is written here: the
 * route shows this as a preview first and creates rows only when the person confirms.
 *
 * Sheets are recognised by their header row, not their names or positions, so a
 * reordered or renamed sheet still imports:
 *   calendar — a row with "Date" and "Format" (plus any of visual / title / hook / outline)
 *   sources  — "Item" with "Source" or "Status"
 *   rules    — "Rule" with "What it means" (or "Meaning" / "Detail")
 *   ideas    — a sheet named like "Parked ideas" (one idea per line) or "Reel ideas" (hook + outline)
 * A "Mix check" sheet is skipped: the app counts that itself.
 */

export interface ImportedPost {
  row: number
  date: string | null
  type: PlanFormat
  title: string
  referenceUrl: string | null
  hook: string | null
  visualDirection: string | null
  contentOutline: string | null
  brackets: string[]
  warnings: string[]
}
export interface ImportedRule { title: string; detail: string | null }
export interface ImportedSource { category: string; item: string; usedIn: string | null; source: string | null }
export interface ImportedIdea { title: string; hook: string | null; outline: string | null; format: PlanFormat | null }

export interface ImportResult {
  posts: ImportedPost[]
  rules: ImportedRule[]
  sources: ImportedSource[]
  ideas: ImportedIdea[]
  warnings: string[]
  sheets: { name: string; used: "calendar" | "sources" | "rules" | "ideas" | "skipped" }[]
}

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024
export const IMPORT_MAX_POSTS = 400

type Cell = ExcelJS.CellValue

/** A cell as the text a person sees in it (rich text, links and formulas included). */
function cellText(v: Cell): string {
  if (v === null || v === undefined) return ""
  if (v instanceof Date) return v.toISOString()
  if (typeof v === "object") {
    if ("richText" in v && Array.isArray(v.richText)) return v.richText.map((r) => r.text).join("")
    if ("hyperlink" in v) {
      const shown = cellText((v as { text?: Cell }).text ?? "")
      const href = String((v as { hyperlink?: string }).hyperlink ?? "")
      return shown && shown !== href && href ? `${shown} ${href}` : shown || href
    }
    if ("result" in v) return cellText((v as { result?: Cell }).result ?? "")
    if ("text" in v) return String((v as { text?: unknown }).text ?? "")
    if ("error" in v) return ""
  }
  return String(v)
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }
const pad = (n: number) => String(n).padStart(2, "0")
const ymd = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null
}

/** "16 Dec 2026", "Dec 16, 2026", "2026-12-16", "16/12/2026" or a real date cell → YYYY-MM-DD. */
function parseDate(v: Cell): string | null {
  if (v instanceof Date) return ymd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate())
  if (typeof v === "number" && v > 20000 && v < 80000) {
    // An Excel serial day number that was not typed as a date.
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86_400_000)
    return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
  }
  const t = cellText(v).trim()
  if (!t) return null
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return ymd(+m[1], +m[2], +m[3])
  const month = (word: string) => MONTHS[word.slice(0, 4).toLowerCase()] ?? MONTHS[word.slice(0, 3).toLowerCase()]
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?[\s,-]+(\d{4})/)
  if (m && month(m[2])) return ymd(+m[3], month(m[2]), +m[1])
  m = t.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/)
  if (m && month(m[1])) return ymd(+m[3], month(m[1]), +m[2])
  m = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/)
  if (m) return ymd(+m[3], +m[2], +m[1]) // Indian order: day first
  return null
}

const clean = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim()
const orNull = (s: string, max: number) => (s ? clean(s).slice(0, max) : null)

function rowsOf(ws: ExcelJS.Worksheet): { n: number; values: Cell[]; text: string[] }[] {
  const out: { n: number; values: Cell[]; text: string[] }[] = []
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    const values: Cell[] = []
    for (let c = 1; c <= Math.min(ws.columnCount || row.cellCount, 40); c++) values.push(row.getCell(c).value)
    out.push({ n, values, text: values.map((v) => clean(cellText(v))) })
  })
  return out
}

/** Index of the first column whose header matches, or -1. */
const col = (header: string[], re: RegExp, taken: Set<number> = new Set()) => header.findIndex((h, i) => !taken.has(i) && re.test(h))

export async function parseCalendarWorkbook(buffer: ArrayBuffer): Promise<ImportResult> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  const result: ImportResult = { posts: [], rules: [], sources: [], ideas: [], warnings: [], sheets: [] }

  for (const ws of wb.worksheets) {
    const rows = rowsOf(ws)
    const name = ws.name.trim()
    const lname = name.toLowerCase()
    const headerAt = (test: (h: string[]) => boolean) => rows.slice(0, 12).findIndex((r) => test(r.text.map((t) => t.toLowerCase())))

    if (/mix\s*check/.test(lname)) {
      result.sheets.push({ name, used: "skipped" })
      continue
    }

    // ── Calendar ────────────────────────────────────────────────────────────
    const calH = headerAt((h) => h.some((x) => /^date\b/.test(x)) && h.some((x) => /format|type/.test(x)))
    if (calH >= 0) {
      const header = rows[calH].text.map((t) => t.toLowerCase())
      const taken = new Set<number>()
      const take = (re: RegExp) => {
        const i = col(header, re, taken)
        if (i >= 0) taken.add(i)
        return i
      }
      const iDate = take(/^date\b/)
      const iFormat = take(/format|type/)
      const iVisual = take(/visual|look|design direction/)
      const iHook = take(/hook/)
      const iTitle = take(/title|topic|idea|theme/)
      const iOutline = take(/outline|slide|content|copy|caption|brief/)
      const iLinks = take(/link|reference|inspiration/)

      for (const r of rows.slice(calH + 1)) {
        const get = (i: number) => (i >= 0 ? r.text[i] ?? "" : "")
        const rawTitle = get(iTitle)
        const hook = get(iHook)
        const outline = get(iOutline)
        const visual = get(iVisual)
        const formatText = get(iFormat)
        // A row with nothing to plan (spacers, totals) is not a post.
        if (![rawTitle, hook, outline, visual, formatText].some(Boolean)) continue
        if (result.posts.length >= IMPORT_MAX_POSTS) {
          result.warnings.push(`Only the first ${IMPORT_MAX_POSTS} calendar rows were read.`)
          break
        }
        const warnings: string[] = []
        const date = iDate >= 0 ? parseDate(r.values[iDate]) : null
        if (!date) warnings.push(get(iDate) ? `Date “${get(iDate)}” not understood — added without a date` : "No date — added without a date")
        let type = parseFormat(formatText)
        if (!type) {
          if (formatText) warnings.push(`Format “${formatText}” not recognised — set to Static`)
          type = "PHOTO"
        }
        const { title: fromTitle, links: titleLinks } = splitTitleAndLinks(rawTitle)
        const { links: extraLinks } = splitTitleAndLinks(get(iLinks))
        const { title: hookText } = splitTitleAndLinks(hook)
        let title = fromTitle
        if (!title) {
          title = (hookText || outline.split(/[|\n]/)[0] || visual).replace(/^\d+\s*(hook\s*[-:]?)?\s*/i, "").trim()
          warnings.push("No title — taken from the hook or outline")
        }
        if (!title) title = date ? `Post for ${date}` : "Untitled post"
        const links = [...new Set([...titleLinks, ...extraLinks])]
        const post: ImportedPost = {
          row: r.n,
          date,
          type,
          title: title.slice(0, 191),
          referenceUrl: links.length ? links.join("\n").slice(0, 4000) : null,
          hook: orNull(hook, 2000),
          visualDirection: orNull(visual, 2000),
          contentOutline: orNull(outline, 8000),
          brackets: [],
          warnings,
        }
        post.brackets = unresolvedBrackets(post.title, post.hook, post.contentOutline)
        result.posts.push(post)
      }
      result.sheets.push({ name, used: "calendar" })
      continue
    }

    // ── Trends & sources ────────────────────────────────────────────────────
    const srcH = headerAt((h) => h.some((x) => /^item\b/.test(x)) && h.some((x) => /source|status/.test(x)))
    if (srcH >= 0) {
      const header = rows[srcH].text.map((t) => t.toLowerCase())
      const iType = col(header, /type|category/)
      const iItem = col(header, /^item\b/)
      const iUsed = col(header, /used/)
      const iSource = col(header, /source|status/)
      for (const r of rows.slice(srcH + 1)) {
        const item = r.text[iItem] ?? ""
        if (!item) continue
        result.sources.push({
          category: (iType >= 0 ? r.text[iType] : "") || "General",
          item: item.slice(0, 4000),
          usedIn: iUsed >= 0 ? orNull(r.text[iUsed] ?? "", 1000) : null,
          source: iSource >= 0 ? orNull(r.text[iSource] ?? "", 4000) : null,
        })
      }
      result.sheets.push({ name, used: "sources" })
      continue
    }

    // ── Rules & gates ───────────────────────────────────────────────────────
    const ruleH = headerAt((h) => h.some((x) => /^rule\b/.test(x)) && h.some((x) => /means|meaning|detail|description/.test(x)))
    if (ruleH >= 0) {
      for (const r of rows.slice(ruleH + 1)) {
        const [a = "", b = ""] = r.text
        if (!a && !b) continue
        // "1 No repetition" → "No repetition": the app keeps its own order.
        const title = a.replace(/^\d+[.)]?\s*/, "").trim() || b.slice(0, 80)
        result.rules.push({ title: title.slice(0, 191), detail: b ? b.slice(0, 4000) : null })
      }
      result.sheets.push({ name, used: "rules" })
      continue
    }

    // ── Ideas ───────────────────────────────────────────────────────────────
    if (/idea|parked|backlog/.test(lname)) {
      const reel = /reel/.test(lname)
      const hdr = headerAt((h) => h.some((x) => /hook/.test(x)))
      if (hdr >= 0) {
        const header = rows[hdr].text.map((t) => t.toLowerCase())
        const iHook = col(header, /hook/)
        const iOutline = col(header, /outline|slide|content/)
        for (const r of rows.slice(hdr + 1)) {
          const hook = r.text[iHook] ?? ""
          const outline = iOutline >= 0 ? r.text[iOutline] ?? "" : ""
          if (!hook && !outline) continue
          result.ideas.push({ title: (hook || outline).slice(0, 120), hook: orNull(hook, 2000), outline: orNull(outline, 8000), format: reel ? "REEL" : null })
        }
      } else {
        // One idea per line. The first line or two are the sheet's own title and note.
        for (const r of rows) {
          const line = r.text.find(Boolean) ?? ""
          if (!line || /^parked ideas$|did not fit|^brief ideas/i.test(line)) continue
          if (r.text.filter(Boolean).length === 1 && line.length <= 191) {
            result.ideas.push({ title: line, hook: null, outline: null, format: reel ? "REEL" : null })
          }
        }
      }
      result.sheets.push({ name, used: "ideas" })
      continue
    }

    result.sheets.push({ name, used: "skipped" })
  }

  if (!result.sheets.some((s) => s.used === "calendar")) {
    result.warnings.push("No calendar sheet found: it needs a header row with “Date” and “Format” columns.")
  }
  return result
}
