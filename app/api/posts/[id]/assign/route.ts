import { type NextRequest, NextResponse } from "next/server"
import { appUrl, sendTemplateInBackground } from "@/lib/mail/send"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { requireCan, requirePermission } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { clientIp } from "@/lib/rate-limit"

export const dynamic = "force-dynamic"

/** `null` clears the assignment. The id arrives as a string from the client. */
const assignSchema = z.object({
  assignedToId: z
    .union([z.coerce.number().int().positive(), z.null()])
    .optional()
    .transform((value) => value ?? null),
})

/**
 * Reassign a post's primary designer. Mutating who works on a post is a management
 * action that also emails the assignee, so it needs Manage-post — not merely a session.
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireCan("posts", "update")
  if (!auth.ok) return auth.response

  try {
    const { id } = await context.params
    const parsed = assignSchema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid input", details: parsed.error.flatten().fieldErrors },
        { status: 422 },
      )
    }
    const assignedToId = parsed.data.assignedToId

    const [existing, assignee] = await Promise.all([
      prisma.post.findUnique({
        where: { id },
        select: { id: true, title: true, assignedToId: true, project: { select: { name: true } } },
      }),
      // A valid-looking id from an untrusted caller is still untrusted: without this the
      // foreign key would fail and surface as a 500.
      assignedToId
        ? prisma.user.findUnique({
            where: { id: assignedToId },
            select: { id: true, name: true, email: true, isActive: true },
          })
        : null,
    ])

    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })
    if (assignedToId && !assignee) {
      return NextResponse.json({ error: "That user does not exist" }, { status: 422 })
    }
    if (assignee && !assignee.isActive && assignee.id !== existing.assignedToId) {
      return NextResponse.json({ error: `${assignee.name ?? "That person"} is deactivated and can't be assigned` }, { status: 422 })
    }

    const post = await prisma.post.update({
      where: { id },
      data: { assignedToId },
      select: {
        id: true,
        title: true,
        assignedToId: true,
        assignedTo: { select: { id: true, name: true, email: true } },
      },
    })

    await logAuditAction({
      userId: String(auth.userId),
      action: "ASSIGN",
      entityType: "Post",
      entityId: id,
      oldValues: JSON.stringify({ assignedToId: existing.assignedToId }),
      newValues: JSON.stringify({ assignedToId }),
      ipAddress: clientIp(request.headers) || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    })

    if (assignee) {
      await prisma.notification.create({
        data: {
          title: "New Task Assigned",
          message: `You have been assigned to work on "${post.title}"`,
          userId: assignee.id,
          link: `/dashboard/projects/posts/${post.id}`,
        },
      })

      // Email is best-effort and never fails the assignment (lib/mail logs the outcome).
      if (assignee.id !== auth.userId) {
        sendTemplateInBackground({
          key: "post.assigned",
          to: [{ email: assignee.email, name: assignee.name }],
          actorId: auth.userId,
          entity: { type: "Post", id: post.id },
          vars: {
            postTitle: post.title,
            projectName: existing.project?.name ?? "",
            postUrl: appUrl(`/dashboard/projects/posts/${post.id}`),
            assignedBy: auth.session.user?.name ?? "Someone",
            dueDate: "see the post",
          },
        })
      }
    }

    return NextResponse.json({ post })
  } catch (error) {
    console.error("[posts/assign] failed:", error)
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
