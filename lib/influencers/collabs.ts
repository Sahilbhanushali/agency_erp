import type { Session } from "next-auth"
import { NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { CanvasAccessError, assertLinkable } from "@/lib/canvas/access"
import { prisma } from "@/lib/prisma"

export const COLLAB_SELECT = {
  id: true, title: true, status: true, fee: true, deliverables: true, dueDate: true, notes: true, createdAt: true,
  client: { select: { id: true, name: true } },
  project: { select: { id: true, name: true } },
  post: { select: { id: true, title: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.InfluencerCollaborationSelect

export class LinkError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

/**
 * The client comes from the campaign (or the post's campaign) — never from the request —
 * and the caller must be able to see the campaign and post they link.
 */
export async function resolveLinks(session: Session, userId: number, input: { projectId?: string | null; postId?: string | null }) {
  try {
    await assertLinkable(session, userId, { projectId: input.projectId ?? null, postId: input.postId ?? null })
  } catch (error) {
    if (error instanceof CanvasAccessError) throw new LinkError(error.status, error.message)
    throw error
  }
  let projectId = input.projectId ?? null
  if (input.postId) {
    const post = await prisma.post.findUnique({ where: { id: input.postId }, select: { projectId: true } })
    if (projectId && post?.projectId && post.projectId !== projectId) throw new LinkError(422, "That post belongs to a different campaign")
    projectId = projectId ?? post?.projectId ?? null
  }
  const clientId = projectId ? (await prisma.project.findUnique({ where: { id: projectId }, select: { clientId: true } }))?.clientId ?? null : null
  return { projectId, postId: input.postId ?? null, clientId }
}

export function linkErrorResponse(error: unknown, what: string) {
  if (error instanceof LinkError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error(`[influencers] ${what} failed`, error)
  return NextResponse.json({ error: `Could not save the ${what}` }, { status: 500 })
}
