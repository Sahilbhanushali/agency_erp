import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { can, requireSession } from "@/lib/api-auth"
import { WorkflowError, assertPostAccess, workflowErrorResponse } from "@/lib/posts/workflow"

export const dynamic = "force-dynamic"

/**
 * The project's content rules as a checklist on one post. A tick counts only for the
 * version it was made on, so an edit sends the post back through the checklist; approval
 * is refused until every active rule is ticked (lib/posts/workflow.ts).
 */
async function checklist(postId: string, viewerMayTick: boolean) {
  const post = await prisma.post.findUnique({ where: { id: postId }, select: { projectId: true, version: true } })
  if (!post) throw new WorkflowError(404, "NOT_FOUND", "Post not found")
  const rules = await prisma.contentRule.findMany({
    where: { projectId: post.projectId, active: true },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      title: true,
      detail: true,
      checks: {
        where: { postId, version: post.version },
        select: { checkedAt: true, checkedBy: { select: { id: true, name: true } } },
      },
    },
  })
  return {
    version: post.version,
    canTick: viewerMayTick,
    rules: rules.map(({ checks, ...r }) => ({ ...r, checked: checks.length > 0, checkedAt: checks[0]?.checkedAt ?? null, checkedBy: checks[0]?.checkedBy ?? null })),
  }
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id } = await context.params
  try {
    await assertPostAccess(auth.session, auth.userId, id, "read")
    return NextResponse.json(await checklist(id, await can(auth.session, "posts", "approve")))
  } catch (error) {
    return workflowErrorResponse(error)
  }
}

const tickSchema = z.object({ ruleId: z.string().min(1).max(40), checked: z.boolean() }).strict()

/** PUT { ruleId, checked } — a reviewer ticks or unticks one rule for the post's current version. */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id } = await context.params
  const parsed = tickSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid checklist update" }, { status: 422 })
  try {
    await assertPostAccess(auth.session, auth.userId, id, "approve")
    const post = await prisma.post.findUnique({ where: { id }, select: { projectId: true, version: true } })
    if (!post) throw new WorkflowError(404, "NOT_FOUND", "Post not found")
    const rule = await prisma.contentRule.findFirst({ where: { id: parsed.data.ruleId, projectId: post.projectId, active: true }, select: { id: true } })
    if (!rule) throw new WorkflowError(404, "NOT_FOUND", "That rule is not on this project")
    if (parsed.data.checked) {
      await prisma.contentRuleCheck.upsert({
        where: { postId_ruleId: { postId: id, ruleId: rule.id } },
        create: { postId: id, ruleId: rule.id, version: post.version, checkedById: auth.userId },
        update: { version: post.version, checkedById: auth.userId, checkedAt: new Date() },
      })
    } else {
      await prisma.contentRuleCheck.deleteMany({ where: { postId: id, ruleId: rule.id } })
    }
    return NextResponse.json(await checklist(id, true))
  } catch (error) {
    return workflowErrorResponse(error)
  }
}
