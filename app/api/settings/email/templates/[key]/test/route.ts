import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { templateByKey } from "@/lib/mail/templates"
import { exampleVars, unknownVariables } from "@/lib/mail/render"
import { sendTemplate } from "@/lib/mail/send"

export const dynamic = "force-dynamic"

const body = z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(10_000) })

/**
 * POST — send the copy being edited, filled with example values, to the person editing
 * it, from their own mailbox if they have one. Shows exactly what recipients would get.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ key: string }> }) {
  const auth = await requireCan("settings", "update")
  if (!auth.ok) return auth.response
  const def = templateByKey((await context.params).key)
  if (!def) return NextResponse.json({ error: "Unknown email" }, { status: 404 })
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Enter a subject and message first" }, { status: 422 })
  if (unknownVariables(def, parsed.data.subject, parsed.data.body).length) return NextResponse.json({ error: "Fix the unknown variables first" }, { status: 422 })
  const me = await prisma.user.findUnique({ where: { id: auth.userId }, select: { email: true, name: true } })
  const result = await sendTemplate({
    key: def.key,
    to: [{ email: me?.email, name: me?.name }],
    vars: exampleVars(def),
    actorId: auth.userId,
    entity: { type: "TemplateTest", id: def.key },
    overrideCopy: parsed.data,
  })
  if (result.sent) return NextResponse.json({ ok: true, to: me?.email })
  return NextResponse.json({ ok: false, error: result.errors[0] ?? "Not sent" }, { status: 502 })
}
