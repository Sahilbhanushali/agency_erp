import { type NextRequest, NextResponse } from "next/server"
import { appUrl, sendTemplateInBackground } from "@/lib/mail/send";
import { PUBLIC_USER_SELECT } from "@/lib/users/public"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import nodemailer from "nodemailer"
import fs from "fs/promises"
import path from "path"
import { requireCan } from "@/lib/api-auth";
import { APP_BASE_URL } from "@/lib/utils"

// Load the comment email template
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await requireCan("posts", "read");
    if (!auth.ok) return auth.response;
    const session = auth.session;
    const { content } = await request.json()
    const postId = params.id

    // Verify post exists and user has access
    const post = await prisma.post.findUnique({
      where: { id: postId },
      include: {
        project: { include: { client: true, clientCompany: { select: { name: true, logo: true } } } },
        assignedTo: { select: { email: true, name: true, id: true } },
      },
    })

    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 })
    }

    // Check if user can comment on this post
    // const canComment =
    //   session.user.role === "ADMIN" ||
    //   session.user.role === "Manager" ||
    //   session.user.role === "Team Lead" ||
    //   session.user.role === "Designer" ||
    //   session.user.role === "Content Writer" ||
    //   session.user.role === "Social Media Manager" ||
    //   post.createdById === session.user.id ||
    //   (session.user.role === "CLIENT" && post.project.client.email === session.user.email)

    // if (!canComment) {
    //   return NextResponse.json({ error: "Cannot comment on this post" }, { status: 403 })
    // }

    const comment = await prisma.comment.create({
      data: {
        content,
        postId,
        userId: Number(session.user.id),
      },
      include: {
        user: { select: PUBLIC_USER_SELECT },
      },
    })

    // Create notification for post creator (if not commenting on own post)
    if (post.createdById !== Number(session.user.id)) {
      await prisma.notification.create({
        data: {
          title: "New comment on your post",
          message: `${session.user.name} commented on "${post.title}".`,
          userId: post.createdById,
          link: `/dashboard/projects/posts/${post.id}`,
        },
      })
    }

    // Create notification for assigned user (if they are not the commenter and not the creator)
    if (
      post.assignedToId && 
      post.assignedToId !== Number(session.user.id) && 
      post.assignedToId !== post.createdById
    ) {
      await prisma.notification.create({
        data: {
          title: "New comment on assigned post",
          message: `${session.user.name} commented on "${post.title}" which is assigned to you.`,
          userId: post.assignedToId,
          link: `/dashboard/projects/posts/${post.id}`,
        },
      })
    }

    // Email the post's creator, designer and project manager (not the commenter).
    {
      const ids = [post.createdById, post.assignedToId, post.project?.managerId].filter((id): id is number => !!id && id !== Number(session.user.id))
      const people = ids.length ? await prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { email: true, name: true } }) : []
      if (people.length) {
        sendTemplateInBackground({
          key: "post.comment",
          to: people.map((u) => ({ email: u.email, name: u.name })),
          actorId: Number(session.user.id),
          entity: { type: "Post", id: post.id },
          vars: {
            postTitle: post.title,
            projectName: post.project?.name ?? "",
            postUrl: appUrl(`/dashboard/projects/posts/${post.id}`),
            commentBy: session.user.name ?? "Someone",
            comment: String(content ?? "").slice(0, 1000),
          },
        });
      }
    }

    return NextResponse.json(comment)
  } catch (error) {
    console.error("Error creating comment:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await requireCan("posts", "read");
    if (!auth.ok) return auth.response;
    const session = auth.session;
    const comments = await prisma.comment.findMany({
      where: { postId: params.id },
      include: { user: { select: PUBLIC_USER_SELECT } },
      orderBy: { createdAt: "desc" },
    })

    return NextResponse.json(comments)
  } catch (error) {
    console.error("Error fetching comments:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
