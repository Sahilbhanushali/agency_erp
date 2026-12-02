import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { requireCan } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { prisma } from "@/lib/prisma"
import { clientIp } from "@/lib/rate-limit"
import { MESSAGE_SELECT, avatarUrlFor, notFound, toWire } from "@/lib/chat/service"

export const dynamic = "force-dynamic"

const PAGE = 50

const querySchema = z.object({ before: z.coerce.number().int().positive().optional() }).strict()

/**
 * GET /api/chat/oversight/conversations/:id/messages[?before=<seq>] — the full history of
 * any direct or group conversation, read-only, for holders of chat_oversight:read.
 *
 * Deliberately touches nothing a member would notice: the reader is not added as a
 * member, no read or delivered receipt moves, and no realtime event is published.
 * Deleted messages stay deleted (toWire strips their content), as for members.
 *
 * Opening a conversation (the first page, no `before`) is written to the audit log, so
 * who read whose chat, and when, is always on record.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireCan("chat_oversight", "read")
  if (!auth.ok) return auth.response
  const { id } = await context.params

  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: "Invalid query" }, { status: 422 })
  const { before } = parsed.data

  try {
    const conversation = await prisma.conversation.findUnique({
      where: { id },
      select: {
        id: true,
        type: true,
        name: true,
        avatarKey: true,
        createdAt: true,
        createdBy: { select: { id: true, name: true } },
        members: {
          select: {
            role: true,
            leftAt: true,
            user: { select: { id: true, name: true, avatar: true } },
          },
          orderBy: { joinedAt: "asc" },
        },
      },
    })
    // Approval discussions follow their post's access rules, not this permission.
    if (!conversation || conversation.type === "APPROVAL") return notFound()

    const rows = await prisma.chatMessage.findMany({
      where: { conversationId: id, ...(before ? { seq: { lt: before } } : {}) },
      select: MESSAGE_SELECT,
      orderBy: { seq: "desc" },
      take: PAGE + 1,
    })

    if (!before) {
      await logAuditAction({
        userId: String(auth.userId),
        action: "CHAT_OVERSIGHT_VIEW",
        entityType: "CONVERSATION",
        entityId: id,
        newValues: JSON.stringify({
          type: conversation.type,
          name: conversation.name,
          memberIds: conversation.members.map((m) => m.user.id),
        }),
        ipAddress: clientIp(request.headers),
        userAgent: request.headers.get("user-agent") ?? undefined,
      })
    }

    const active = conversation.members.filter((m) => m.leftAt === null)
    return NextResponse.json({
      conversation: {
        id: conversation.id,
        type: conversation.type,
        name:
          conversation.type === "DIRECT"
            ? conversation.members.map((m) => m.user.name).join(" & ") || "Former members"
            : conversation.name,
        avatarUrl: conversation.type === "GROUP" ? avatarUrlFor(conversation) : null,
        createdAt: conversation.createdAt,
        createdBy: conversation.createdBy,
        members: active.map((m) => ({ ...m.user, role: m.role })),
        formerMembers: conversation.members.filter((m) => m.leftAt !== null).map((m) => m.user),
      },
      messages: rows.slice(0, PAGE).reverse().map(toWire),
      hasMore: rows.length > PAGE,
    })
  } catch (error) {
    console.error("[chat/oversight] messages failed:", error)
    return NextResponse.json({ error: "Could not load messages" }, { status: 500 })
  }
}
