import { NextResponse, type NextRequest } from "next/server"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { requireSession } from "@/lib/api-auth"
import { invalid, serverError } from "@/lib/content-calendar/access"
import { dateToScheduled, planPostUpdateSchema } from "@/lib/content-calendar/schema"
import { PLAN_POST_SELECT } from "@/lib/content-calendar/service"
import { WorkflowError, assertPostAccess, transitionPost, workflowErrorResponse } from "@/lib/posts/workflow"

export const dynamic = "force-dynamic"

/**
 * PATCH — an inline edit from the plan table.
 *
 * A change to what the post SAYS (title, format, hook, visual, outline, links) goes through
 * the workflow engine as an edit, so an approved post goes back for approval exactly as it
 * would from the post page, and a stale screen gets a 409. Moving a post to another day
 * is not a content change and does not reset approval — but a post that is already
 * scheduled is moved by rescheduling it, not from the planner.
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string; postId: string }> }) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id: projectId, postId } = await context.params
  const parsed = planPostUpdateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  const { expectedVersion, date, ...content } = parsed.data

  try {
    // Scope and permission first; a post in another project is "not found" here.
    await assertPostAccess(auth.session, auth.userId, postId, "update")
    const post = await prisma.post.findFirst({ where: { id: postId, projectId }, select: { id: true, status: true, version: true } })
    if (!post) throw new WorkflowError(404, "NOT_FOUND", "Post not found")
    if (expectedVersion !== undefined && expectedVersion !== post.version) {
      throw new WorkflowError(409, "STALE", "This post changed since you opened it. Refresh to see the latest version.")
    }

    const dateData: Prisma.PostUpdateManyMutationInput = {}
    if (date !== undefined) {
      if (post.status === "SCHEDULED") {
        throw new WorkflowError(409, "SCHEDULED", "This post is already scheduled. Reschedule it from the post page.")
      }
      if (post.status === "POSTED" || post.status === "CANCELLED") {
        throw new WorkflowError(409, "FROZEN", "Published and cancelled posts cannot be moved.")
      }
      dateData.scheduledAt = date ? dateToScheduled(date) : null
    }

    if (Object.keys(content).length > 0) {
      await transitionPost({
        postId,
        action: "EDIT_INVALIDATE",
        actor: { type: "USER", session: auth.session, userId: auth.userId },
        expectedVersion: post.version,
        extraData: { ...content, ...dateData },
      })
    } else if (date !== undefined) {
      const { count } = await prisma.post.updateMany({ where: { id: postId, version: post.version, status: post.status }, data: dateData })
      if (count === 0) throw new WorkflowError(409, "CONFLICT", "Someone else updated this post at the same time. Refresh and try again.")
    }

    const updated = await prisma.post.findUnique({ where: { id: postId }, select: PLAN_POST_SELECT })
    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof WorkflowError) return workflowErrorResponse(error)
    return serverError("calendar edit", error, "Could not save the change")
  }
}
