import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireSession } from "@/lib/api-auth"
import { googleFonts } from "@/lib/canvas/google-fonts"

const query = z.object({
  q: z.string().trim().max(60).optional(),
  category: z.enum(["Sans Serif", "Serif", "Display", "Handwriting", "Monospace"]).optional(),
  script: z.enum(["devanagari", "gujarati", "bengali", "tamil", "telugu", "kannada", "malayalam", "gurmukhi", "arabic"]).optional(),
  family: z.string().regex(/^[A-Za-z0-9 ]{1,60}$/).optional(),
  page: z.coerce.number().int().min(1).max(200).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(40),
})

/**
 * GET — search the Google Fonts catalogue for the board font picker (most popular first),
 * or ?family= for one family's weights. Metadata only; cached server-side for a week.
 */
export async function GET(request: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: "Invalid font search" }, { status: 400 })
  const { q, category, script, family, page, limit } = parsed.data

  try {
    const all = await googleFonts()
    if (family) {
      const one = all.find((f) => f.family === family)
      return one ? NextResponse.json({ font: one }) : NextResponse.json({ error: "Font not found" }, { status: 404 })
    }
    const needle = q?.toLowerCase()
    const matches = all.filter((f) => (!needle || f.family.toLowerCase().includes(needle)) && (!category || f.category === category) && (!script || f.scripts.includes(script)))
    return NextResponse.json(
      { fonts: matches.slice((page - 1) * limit, page * limit), total: matches.length, page, hasMore: page * limit < matches.length },
      { headers: { "Cache-Control": "private, max-age=3600" } },
    )
  } catch {
    return NextResponse.json({ error: "The Google Fonts list could not be loaded right now. The built-in fonts still work." }, { status: 503 })
  }
}
