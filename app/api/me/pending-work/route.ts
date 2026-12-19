import { NextResponse } from "next/server"
import { isClientContact, requireSession } from "@/lib/api-auth"
import { reminderFeed } from "@/lib/reminders/feed"

export const dynamic = "force-dynamic"

/**
 * GET /api/me/pending-work — the signed-in person's reminders: their own work, approvals
 * waiting on them, and updates on work they handed out. Only ever about the caller.
 */
export async function GET() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const empty = { items: [], counts: { mine: 0, decide: 0, updates: 0, overdue: 0, approvals: 0 }, more: { overdue: false, approvals: false, teamOverdue: 0 }, modules: { tasks: 0, posts: 0, approvals: 0 } }
  if (await isClientContact(auth.session)) return NextResponse.json(empty)
  try {
    const feed = await reminderFeed(auth.session, auth.userId)
    return NextResponse.json(feed, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    console.error("[me/pending-work] failed:", error)
    return NextResponse.json({ error: "Could not load reminders" }, { status: 500 })
  }
}
