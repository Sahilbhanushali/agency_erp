import { NextResponse, type NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"
import { invalid, requireProjectAccess, serverError } from "@/lib/content-calendar/access"
import { ruleUpdateSchema } from "@/lib/content-calendar/schema"

export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string; ruleId: string }> }
const SELECT = { id: true, title: true, detail: true, active: true, position: true } as const

/** PATCH — rename, reword, reorder, or switch a rule off (it stops gating approval). Audited: rules gate approval. */
export async function PATCH(request: NextRequest, context: Ctx) {
  const { id, ruleId } = await context.params
  const gate = await requireProjectAccess(id, "projects", "update")
  if (!gate.ok) return gate.response
  const parsed = ruleUpdateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    const before = await prisma.contentRule.findFirst({ where: { id: ruleId, projectId: id }, select: SELECT })
    if (!before) return NextResponse.json({ error: "Rule not found" }, { status: 404 })
    const rule = await prisma.contentRule.update({ where: { id: ruleId }, data: parsed.data, select: SELECT })
    await prisma.auditLog.create({ data: { userId: gate.userId, action: "CONTENT_RULE_UPDATE", entityType: "ContentRule", entityId: ruleId, oldValues: JSON.stringify(before), newValues: JSON.stringify(rule) } })
    return NextResponse.json(rule)
  } catch (error) {
    return serverError("rule update", error, "Could not save the rule")
  }
}

/** DELETE — remove a rule and its ticks. Audited. */
export async function DELETE(_request: NextRequest, context: Ctx) {
  const { id, ruleId } = await context.params
  const gate = await requireProjectAccess(id, "projects", "update")
  if (!gate.ok) return gate.response
  try {
    const before = await prisma.contentRule.findFirst({ where: { id: ruleId, projectId: id }, select: SELECT })
    if (!before) return NextResponse.json({ error: "Rule not found" }, { status: 404 })
    await prisma.contentRule.delete({ where: { id: ruleId } })
    await prisma.auditLog.create({ data: { userId: gate.userId, action: "CONTENT_RULE_DELETE", entityType: "ContentRule", entityId: ruleId, oldValues: JSON.stringify({ projectId: id, ...before }) } })
    return NextResponse.json({ ok: true })
  } catch (error) {
    return serverError("rule delete", error, "Could not delete the rule")
  }
}
