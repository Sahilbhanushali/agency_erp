import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { templateByKey } from "@/lib/mail/templates"
import { misplacedBlocks, unknownVariables } from "@/lib/mail/render"

export const dynamic = "force-dynamic"

const body = z.object({
  subject: z.string().trim().min(1, "Give the email a subject").max(200),
  body: z.string().trim().min(1, "The message can't be empty").max(10_000),
  enabled: z.boolean().default(true),
})

/** PUT — save an edited copy. Only the template's own {{variables}} are accepted. */
export async function PUT(request: NextRequest, context: { params: Promise<{ key: string }> }) {
  const auth = await requireCan("settings", "update")
  if (!auth.ok) return auth.response
  const def = templateByKey((await context.params).key)
  if (!def) return NextResponse.json({ error: "Unknown email" }, { status: 404 })
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid template", details: parsed.error.flatten().fieldErrors }, { status: 422 })
  const unknown = unknownVariables(def, parsed.data.subject, parsed.data.body)
  if (unknown.length) {
    return NextResponse.json({ error: `Unknown variable${unknown.length > 1 ? "s" : ""}: ${unknown.map((u) => `{{${u}}}`).join(", ")}. Use one from the list.`, details: { body: [`Unknown: ${unknown.join(", ")}`] } }, { status: 422 })
  }
  const misplaced = misplacedBlocks(def, parsed.data.body)
  if (misplaced.length) {
    return NextResponse.json({ error: `Put ${misplaced.map((m) => `{{${m}}}`).join(", ")} on a line of its own.`, details: { body: ["Block variables need their own line"] } }, { status: 422 })
  }
  const before = await prisma.emailTemplate.findUnique({ where: { key: def.key }, select: { subject: true, body: true, enabled: true } })
  const saved = await prisma.emailTemplate.upsert({
    where: { key: def.key },
    create: { key: def.key, ...parsed.data, updatedById: auth.userId },
    update: { ...parsed.data, updatedById: auth.userId },
    select: { key: true, subject: true, body: true, enabled: true, updatedAt: true },
  })
  await prisma.auditLog.create({
    data: { userId: auth.userId, action: "EMAIL_TEMPLATE_SAVED", entityType: "EmailTemplate", entityId: def.key, oldValues: before ? JSON.stringify(before) : null, newValues: JSON.stringify(parsed.data) },
  })
  return NextResponse.json({ saved })
}

/** DELETE — discard the edit and go back to the built-in wording. */
export async function DELETE(_request: NextRequest, context: { params: Promise<{ key: string }> }) {
  const auth = await requireCan("settings", "update")
  if (!auth.ok) return auth.response
  const def = templateByKey((await context.params).key)
  if (!def) return NextResponse.json({ error: "Unknown email" }, { status: 404 })
  const before = await prisma.emailTemplate.findUnique({ where: { key: def.key } })
  if (before) {
    await prisma.emailTemplate.delete({ where: { key: def.key } })
    await prisma.auditLog.create({ data: { userId: auth.userId, action: "EMAIL_TEMPLATE_RESET", entityType: "EmailTemplate", entityId: def.key, oldValues: JSON.stringify({ subject: before.subject, body: before.body, enabled: before.enabled }) } })
  }
  return NextResponse.json({ ok: true })
}
