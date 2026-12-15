import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"

/** Any client that can write a PostEvent: the app client or a transaction. */
type Tx = { postEvent: { create: (args: { data: Prisma.PostEventUncheckedCreateInput }) => Promise<unknown> } }

export type PostEventType = "PLANNED_DATE_CHANGED" | "MEDIA_REMOVED" | "TODO_LINKED"

/**
 * Append a non-workflow event to a post's timeline (workflow decisions and edits go
 * through PostStatusChange). Never throws: losing a history line must not fail the
 * change it describes.
 */
export async function recordPostEvent(
  e: {
    postId: string
    type: PostEventType
    actorId?: number | null
    actorName?: string | null
    fromValue?: string | null
    toValue?: string | null
    note?: string | null
    metadata?: Prisma.InputJsonValue
  },
  tx: Tx = prisma,
) {
  try {
    await tx.postEvent.create({ data: { ...e, actorId: e.actorId ?? null } })
  } catch (error) {
    console.error("[post-events] could not record", e.type, "for", e.postId, error)
  }
}

/**
 * May this person link their work to this post? Same rule as reading it: anyone who
 * plans content for every client, or someone attached to the post or its project.
 * Returns false rather than throwing, for use in input validation.
 */
export async function canLinkPost(session: import("next-auth").Session, userId: number, postId: string): Promise<boolean> {
  const { assertPostAccess } = await import("@/lib/posts/workflow")
  try {
    await assertPostAccess(session, userId, postId, "read")
    return true
  } catch {
    return false
  }
}
