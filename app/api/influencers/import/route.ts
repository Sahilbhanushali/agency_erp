import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { can, requireCan } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { googleSheetCsvUrl, parseInfluencerSheet } from "@/lib/influencers/import"
import { applyImport, planImport } from "@/lib/influencers/service"

const MAX_BYTES = 2 * 1024 * 1024
const MAX_ROWS = 5_000

const body = z.discriminatedUnion("source", [
  z.object({ source: z.literal("sheet"), url: z.string().max(500), dryRun: z.boolean().default(true) }).strict(),
  z.object({ source: z.literal("csv"), csv: z.string().max(MAX_BYTES), dryRun: z.boolean().default(true) }).strict(),
])

/** Reads a public Google Sheet as CSV. Only docs.google.com sheet links are accepted. */
async function readSheet(link: string): Promise<string> {
  const url = googleSheetCsvUrl(link)
  if (!url) throw new ImportError("Paste a Google Sheets link (https://docs.google.com/spreadsheets/d/…).")
  const res = await fetch(url, { redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch(() => null)
  if (!res?.ok) throw new ImportError("Google didn't return the sheet. Check the link, or upload the sheet as a CSV file instead.")
  if (!(res.headers.get("content-type") ?? "").includes("text/csv")) {
    throw new ImportError("This sheet isn't shared publicly. In Google Sheets choose Share → “Anyone with the link can view”, or download it as CSV and upload the file.")
  }
  const length = Number(res.headers.get("content-length") ?? 0)
  if (length > MAX_BYTES) throw new ImportError("The sheet is larger than 2 MB.")
  const text = await res.text()
  if (text.length > MAX_BYTES) throw new ImportError("The sheet is larger than 2 MB.")
  return text
}

class ImportError extends Error {}

/**
 * POST — import influencers from a Google Sheet or CSV. `dryRun` (default) only reports
 * what would happen; the same body with dryRun:false does it. Matching is by Instagram
 * username, then phone; existing records only get their empty fields filled.
 */
export async function POST(request: NextRequest) {
  const auth = await requireCan("influencers", "create")
  if (!auth.ok) return auth.response
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Choose a Google Sheet link or a CSV file" }, { status: 422 })
  const input = parsed.data

  try {
    const text = input.source === "sheet" ? await readSheet(input.url) : input.csv
    let sheet: ReturnType<typeof parseInfluencerSheet>
    try {
      sheet = parseInfluencerSheet(text)
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Could not read the sheet" }, { status: 422 })
    }
    if (sheet.rows.length === 0) return NextResponse.json({ error: "The sheet has no rows under its header." }, { status: 422 })
    if (sheet.rows.length > MAX_ROWS) return NextResponse.json({ error: `Up to ${MAX_ROWS} rows at a time.` }, { status: 422 })

    const valid = sheet.rows.flatMap((r) => (r.row ? [r.row] : []))
    const skipped = sheet.rows.filter((r) => !r.row).map((r) => ({ line: r.line, error: r.error ?? "Unreadable row" }))
    const plan = await planImport(valid)
    const reveal = await can(auth.session, "influencers", "reveal")
    const summary = {
      rows: sheet.rows.length,
      create: plan.create.length,
      update: plan.update.length,
      unchanged: plan.unchanged,
      mergedInFile: plan.mergedInFile,
      skipped,
      unmappedColumns: sheet.unmapped,
      // A sample to check the columns were read right; contact details only for those allowed.
      sample: plan.create.slice(0, 8).map((r) => ({
        name: r.name, handle: r.handle, followers: r.followers, location: r.location, niches: r.niches, status: r.status, realEstateFit: r.realEstateFit,
        ...(reveal ? { phone: r.phone, email: r.email } : { hasPhone: !!r.phone, hasEmail: !!r.email }),
      })),
    }
    if (input.dryRun) return NextResponse.json({ dryRun: true, ...summary })

    await applyImport(plan, auth.userId)
    await logAuditAction({
      userId: String(auth.userId), action: "CREATE", entityType: "INFLUENCER_IMPORT",
      newValues: JSON.stringify({ source: input.source, rows: summary.rows, created: summary.create, updated: summary.update, skipped: skipped.length }),
    })
    return NextResponse.json({ dryRun: false, ...summary })
  } catch (error) {
    if (error instanceof ImportError) return NextResponse.json({ error: error.message }, { status: 422 })
    console.error("[influencers] import failed", error)
    return NextResponse.json({ error: "The import failed. Nothing was changed." }, { status: 500 })
  }
}
