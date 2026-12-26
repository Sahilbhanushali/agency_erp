/**
 * Fetches a shared Google Sheet (or an .xlsx kept in Google Drive) as an .xlsx workbook,
 * every tab included, for the content calendar import.
 *
 * The server never fetches a URL the user typed: only the file id is taken from the link,
 * and the request goes to a fixed Google endpoint built from it. Google answers with a
 * redirect to its own download host; the final host is checked too.
 */

export class SheetLinkError extends Error {
  constructor(message: string, public status = 422) {
    super(message)
  }
}

const ID = /^[A-Za-z0-9_-]{20,100}$/
const FINAL_HOSTS = [/(^|\.)google\.com$/, /(^|\.)googleusercontent\.com$/]

/** The Drive file id in a Sheets or Drive link, or null if it is not one. */
export function googleFileId(link: string): string | null {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:") return null
  let id: string | undefined
  if (url.hostname === "docs.google.com") id = url.pathname.match(/^\/spreadsheets\/d\/([^/]+)/)?.[1]
  else if (url.hostname === "drive.google.com") {
    id = url.pathname.match(/^\/file\/d\/([^/]+)/)?.[1] ?? (url.pathname === "/open" || url.pathname === "/uc" ? url.searchParams.get("id") ?? undefined : undefined)
  }
  return id && ID.test(id) ? id : null
}

const isXlsx = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04

/** Reads at most `max` bytes; a larger body is refused rather than buffered. */
async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? 0)
  if (declared > max) throw new SheetLinkError("That sheet is over 5 MB.", 413)
  const reader = res.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw new SheetLinkError("That sheet is over 5 MB.", 413)
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

async function tryDownload(url: string, max: number): Promise<Uint8Array | null> {
  const res = await fetch(url, { redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(25_000) }).catch(() => null)
  if (!res?.ok) return null
  const host = new URL(res.url).hostname
  if (!FINAL_HOSTS.some((h) => h.test(host))) return null
  const body = await readCapped(res, max)
  return isXlsx(body) ? body : null
}

/**
 * The workbook behind a Sheets or Drive link. A native Google Sheet is exported as .xlsx;
 * an .xlsx stored in Drive (the editor shows it with an "XLSX" badge) is downloaded as is.
 */
export async function fetchSheetWorkbook(link: string, max: number): Promise<ArrayBuffer> {
  const id = googleFileId(link)
  if (!id) throw new SheetLinkError("Paste a Google Sheets or Google Drive link (https://docs.google.com/spreadsheets/d/…).")
  const body =
    (await tryDownload(`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, max)) ??
    (await tryDownload(`https://drive.google.com/uc?export=download&id=${id}`, max))
  if (!body) {
    throw new SheetLinkError(
      "Google didn't hand over that sheet. Share it as “Anyone with the link can view” (Share → General access), or download it as .xlsx and upload the file.",
    )
  }
  return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer
}
