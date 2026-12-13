import { NextResponse } from "next/server"
import { requireSession } from "@/lib/api-auth"
import { reverifyMailbox } from "@/lib/mail/mailboxes"

export const dynamic = "force-dynamic"

/** POST — log in to your saved mailbox again and record the result. */
export async function POST() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const result = await reverifyMailbox(auth.userId)
  if (!result) return NextResponse.json({ error: "You have no mailbox saved" }, { status: 404 })
  return NextResponse.json(result)
}
