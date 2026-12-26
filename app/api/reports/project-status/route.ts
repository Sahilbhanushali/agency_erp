import { type NextRequest, NextResponse } from "next/server"
import { requireCan } from "@/lib/api-auth"
import { isCronRequest } from "@/lib/cron-auth"
import { sendProjectStatusReports } from "@/lib/reports/project-status"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * The daily project status report.
 *
 *   GET            who would be emailed and how many projects each gets; sends nothing
 *   POST           send now. The scheduler's timed run (?trigger=schedule) sends at most
 *                  once a day; "Run now" and a person's POST always send.
 */
export async function GET() {
  const auth = await requireCan("settings", "read")
  if (!auth.ok) return auth.response
  try {
    return NextResponse.json(await sendProjectStatusReports({ dryRun: true }))
  } catch (error) {
    console.error("[reports/project-status] preview failed:", error)
    return NextResponse.json({ error: "Could not work out the report" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const cron = isCronRequest(request)
  if (!cron) {
    const auth = await requireCan("settings", "update")
    if (!auth.ok) return auth.response
  }
  try {
    const scheduled = cron && request.nextUrl.searchParams.get("trigger") === "schedule"
    return NextResponse.json(await sendProjectStatusReports({ oncePerDay: scheduled }))
  } catch (error) {
    console.error("[reports/project-status] send failed:", error)
    return NextResponse.json({ error: "Could not send the report" }, { status: 500 })
  }
}
