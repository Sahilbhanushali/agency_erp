import { NextResponse, type NextRequest } from "next/server"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import { requireCan } from "@/lib/api-auth"
import { prisma } from "@/lib/prisma"
import { MESSAGE_SELECT, avatarUrlFor, toWire } from "@/lib/chat/service"

export const dynamic = "force-dynamic"

const PAGE = 30
/** Names shown per row; the count covers the rest. */
const MEMBER_PREVIEW = 6

const querySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    cursor: z.string().max(64).optional(),
  })
  .strict()

/**
 * GET /api/chat/oversight/conversations — every direct and group conversation, newest
 * activity first, for holders of chat_oversight:read. Paged by cursor; `q` matches the
 * group name or any member's name.
 *
 * Approval discussions are left out: they belong to their post and its access rules.
 * Listing is not logged — opening a conversation's messages is.
 */
export async function GET(request: NextRequest) {
  const auth = await requireCan("chat_oversight", "read")
  if (!auth.ok) return auth.response

  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid query" }, { status: 422 })
  }
  const { q, cursor } = parsed.data

  const where: Prisma.ConversationWhereInput = {
    type: { in: ["DIRECT", "GROUP"] },
    ...(q
      ? {
          OR: [
            { name: { contains: q } },
            { members: { some: { user: { name: { contains: q } } } } },
          ],
        }
      : {}),
  }

  try {
    const rows = await prisma.conversation.findMany({
      where,
      select: {
        id: true,
        type: true,
        name: true,
        avatarKey: true,
        lastSeq: true,
        lastMessageAt: true,
        createdAt: true,
        _count: { select: { members: { where: { leftAt: null } } } },
        members: {
          where: { leftAt: null },
          select: { user: { select: { id: true, name: true, avatar: true } } },
          orderBy: { joinedAt: "asc" },
          take: MEMBER_PREVIEW,
        },
      },
      orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
      take: PAGE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })

    const page = rows.slice(0, PAGE)
    const withMessages = page.filter((c) => c.lastSeq > 0)
    const lastMessages = withMessages.length
      ? await prisma.chatMessage.findMany({
          where: { OR: withMessages.map((c) => ({ conversationId: c.id, seq: c.lastSeq })) },
          select: MESSAGE_SELECT,
        })
      : []
    const lastById = new Map(lastMessages.map((m) => [m.conversationId, toWire(m)]))

    return NextResponse.json({
      conversations: page.map((c) => {
        const members = c.members.map((m) => m.user)
        return {
          id: c.id,
          type: c.type,
          // A direct chat has no name of its own: it is the two people in it.
          name: c.type === "DIRECT" ? members.map((m) => m.name).join(" & ") || "Former members" : c.name,
          avatarUrl: c.type === "GROUP" ? avatarUrlFor(c) : null,
          memberCount: c._count.members,
          members,
          lastMessageAt: c.lastMessageAt ?? c.createdAt,
          lastMessage: lastById.get(c.id) ?? null,
        }
      }),
      nextCursor: rows.length > PAGE ? page[page.length - 1]?.id ?? null : null,
    })
  } catch (error) {
    console.error("[chat/oversight] list failed:", error)
    return NextResponse.json({ error: "Could not load conversations" }, { status: 500 })
  }
}
