import { NextResponse, type NextRequest } from "next/server"
import { prisma } from "@/lib/prisma"
import { invalid, requireProjectAccess, serverError } from "@/lib/content-calendar/access"
import { ruleCreateSchema } from "@/lib/content-calendar/schema"

export const dynamic = "force-dynamic"

const RULE_SELECT = { id: true, title: true, detail: true, active: true, position: true } as const

/** GET — the project's content rules ("Rules & gates"), in order. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const gate = await requireProjectAccess(id, "posts", "read")
  if (!gate.ok) return gate.response
  try {
    const rules = await prisma.contentRule.findMany({ where: { projectId: id }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], take: 100, select: RULE_SELECT })
    return NextResponse.json({ rules })
  } catch (error) {
    return serverError("rules list", error, "Could not load the rules")
  }
}

/** POST — add a rule. Rules gate approval, so changing them needs project edit rights. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const gate = await requireProjectAccess(id, "projects", "update")
  if (!gate.ok) return gate.response
  const parsed = ruleCreateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    if ((await prisma.contentRule.count({ where: { projectId: id } })) >= 100) {
      return NextResponse.json({ error: "A project can have up to 100 rules" }, { status: 409 })
    }
    const last = await prisma.contentRule.findFirst({ where: { projectId: id }, orderBy: { position: "desc" }, select: { position: true } })
    const rule = await prisma.contentRule.create({
      data: { projectId: id, title: parsed.data.title, detail: parsed.data.detail ?? null, position: (last?.position ?? 0) + 10 },
      select: RULE_SELECT,
    })
    await prisma.auditLog.create({ data: { userId: gate.userId, action: "CONTENT_RULE_CREATE", entityType: "ContentRule", entityId: rule.id, newValues: JSON.stringify({ projectId: id, title: rule.title }) } })
    return NextResponse.json(rule, { status: 201 })
  } catch (error) {
    return serverError("rule create", error, "Could not add the rule")
  }
}
