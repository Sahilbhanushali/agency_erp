import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { contentScope, isClientContact, requireSession } from "@/lib/api-auth"
import { postsAttachedTo } from "@/lib/posts/workflow"
import { stageOf, STAGE_LABELS, type WorkflowStatus } from "@/lib/posts/workflow-rules"
import { projectCompanyName } from "@/lib/client-company"

export const dynamic = "force-dynamic"

const query = z.object({
  search: z.string().trim().max(100).optional(),
  projectId: z.string().trim().max(64).optional(),
  /** Resolve specific posts (e.g. the one already linked) regardless of search. */
  ids: z.string().trim().max(1000).optional(),
})

/**
 * GET /api/posts/options — posts to pick from when linking a task or to-do: title,
 * client, project and stage. Only posts the caller may see; at most 20.
 */
export async function GET(request: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: "Invalid query" }, { status: 422 })
  const { search, projectId, ids } = parsed.data
  if (await isClientContact(auth.session)) return NextResponse.json({ posts: [] })
  const scope = await contentScope(auth.session)
  const where: Prisma.PostWhereInput = {
    AND: [
      scope === "all" ? {} : postsAttachedTo(auth.userId),
      ids ? { id: { in: ids.split(",").filter(Boolean).slice(0, 20) } } : { status: { not: "CANCELLED" } },
      projectId ? { projectId } : {},
      search ? { OR: [{ title: { contains: search } }, { project: { name: { contains: search } } }] } : {},
    ],
  }
  try {
    const posts = await prisma.post.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      take: 20,
      select: {
        id: true, title: true, type: true, status: true, requiresClientApproval: true, scheduledAt: true,
        project: { select: { id: true, name: true, client: { select: { name: true, company: true } }, clientCompany: { select: { name: true } } } },
      },
    })
    return NextResponse.json({
      posts: posts.map((p) => {
        const stage = stageOf({ status: p.status as WorkflowStatus, requiresClientApproval: p.requiresClientApproval })
        return {
          id: p.id, title: p.title, type: p.type, scheduledAt: p.scheduledAt, stage, stageLabel: STAGE_LABELS[stage],
          project: { id: p.project.id, name: p.project.name },
          client: projectCompanyName(p.project) ?? p.project.client?.name ?? null,
        }
      }),
    })
  } catch (error) {
    console.error("[posts/options] failed:", error)
    return NextResponse.json({ error: "Could not load posts" }, { status: 500 })
  }
}
