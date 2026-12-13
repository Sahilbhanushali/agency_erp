import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"

/**
 * The Google Fonts catalogue (~1,900 families) for the board font picker.
 *
 * Fetched from Google at most once a week per server: kept in memory, and on disk so a
 * restart does not refetch. If Google is unreachable the last copy keeps working.
 * Only metadata comes through here — the font files themselves are loaded by the
 * browser from Google's CSS API, once per family (components/canvas/font-loader.ts).
 */
export type GoogleFont = { family: string; category: string; weights: number[]; italic: boolean; scripts: string[]; popularity: number }

const SOURCE = "https://fonts.google.com/metadata/fonts"
const TTL_MS = 7 * 24 * 60 * 60 * 1000
const CACHE_FILE = path.join(process.env.CHAT_STORAGE_DIR ? path.dirname(process.env.CHAT_STORAGE_DIR) : path.join(process.cwd(), "storage"), "cache", "google-fonts.json")

let memory: { at: number; fonts: GoogleFont[] } | null = null
let inflight: Promise<GoogleFont[]> | null = null

type RawFamily = { family: string; category: string; fonts: Record<string, unknown>; subsets: string[]; popularity: number }

function slim(raw: RawFamily[]): GoogleFont[] {
  return raw
    .map((f) => {
      const keys = Object.keys(f.fonts ?? {})
      const weights = [...new Set(keys.map((k) => Number.parseInt(k, 10)).filter((n) => n >= 100 && n <= 900))].sort((a, b) => a - b)
      return {
        family: f.family,
        category: f.category,
        weights: weights.length ? weights : [400],
        italic: keys.some((k) => k.endsWith("i")),
        scripts: (f.subsets ?? []).filter((s) => s !== "menu"),
        popularity: f.popularity ?? 9_999,
      }
    })
    .filter((f) => /^[A-Za-z0-9 ]{1,60}$/.test(f.family))
    .sort((a, b) => a.popularity - b.popularity)
}

async function fetchFromGoogle(): Promise<GoogleFont[]> {
  const res = await fetch(SOURCE, { cache: "no-store", signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`Google Fonts catalogue: HTTP ${res.status}`)
  const text = await res.text()
  const json = JSON.parse(text.slice(text.indexOf("{"))) as { familyMetadataList: RawFamily[] }
  return slim(json.familyMetadataList)
}

async function readDisk(): Promise<{ at: number; fonts: GoogleFont[] } | null> {
  try {
    return JSON.parse(await readFile(CACHE_FILE, "utf8"))
  } catch {
    return null
  }
}

export async function googleFonts(): Promise<GoogleFont[]> {
  if (memory && Date.now() - memory.at < TTL_MS) return memory.fonts
  if (inflight) return inflight
  inflight = (async () => {
    const disk = memory ?? (await readDisk())
    if (disk && Date.now() - disk.at < TTL_MS) return (memory = disk).fonts
    try {
      const fonts = await fetchFromGoogle()
      memory = { at: Date.now(), fonts }
      await mkdir(path.dirname(CACHE_FILE), { recursive: true })
      await writeFile(CACHE_FILE, JSON.stringify(memory)).catch((e) => console.error("[google-fonts] cache write failed", e))
      return fonts
    } catch (error) {
      console.error("[google-fonts] refresh failed", error)
      if (disk) return (memory = disk).fonts // stale beats nothing
      throw error
    }
  })().finally(() => {
    inflight = null
  })
  return inflight
}
