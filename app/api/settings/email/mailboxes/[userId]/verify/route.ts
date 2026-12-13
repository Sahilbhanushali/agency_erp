import { type NextRequest, NextResponse } from "next/server"
import { requireCan } from "@/lib/api-auth"
import { reverifyMailbox } from "@/lib/mail/mailboxes"

export const dynamic = "force-dynamic"

/** POST — log in to the saved mailbox again and record the result. */
export async function POST(_request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const auth = await requireCan("settings", "update")
  if (!auth.ok) return auth.response
  const userId = Number((await context.params).userId)
  if (!Number.isInteger(userId) || userId <= 0) return NextResponse.json({ error: "Invalid user" }, { status: 422 })
  const result = await reverifyMailbox(userId)
  if (!result) return NextResponse.json({ error: "No mailbox saved for this person" }, { status: 404 })
  return NextResponse.json(result)
}
