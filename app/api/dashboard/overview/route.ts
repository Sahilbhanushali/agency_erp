import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireSession } from "@/lib/api-auth"
import { buildDashboard, DashboardAccessError } from "@/lib/dashboard/overview"

export const dynamic = "force-dynamic"

const query = z.object({ project: z.string().trim().min(1).max(64).nullable() })

/** GET /api/dashboard/overview?project=<id> — every widget, scoped to the caller and project. */
export async function GET(request: NextRequest) {
  // Everyone signed in gets at least their own dashboard (it is the home page; roles
  // created before dashboard:read existed don't hold it). Wider views need
  // dashboard:read_team / read_all, and every widget checks its own module permission.
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const parsed = query.safeParse({ project: request.nextUrl.searchParams.get("project") })
  if (!parsed.success) return NextResponse.json({ error: "Invalid project" }, { status: 422 })
  try {
    const data = await buildDashboard({ session: auth.session, userId: auth.userId, projectId: parsed.data.project })
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    if (error instanceof DashboardAccessError) return NextResponse.json({ error: error.message }, { status: 403 })
    console.error("[dashboard/overview] failed:", error)
    return NextResponse.json({ error: "Could not load the dashboard" }, { status: 500 })
  }
}
