import { requireCan } from "@/lib/api-auth";
import { z } from "zod";
import { type NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { inAppFilter, preferencesFor } from "@/lib/notifications/preferences"

export async function GET() {
  try {
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = parseInt(session.user.id, 10);

    if (isNaN(userId)) {
      return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
    }

    const notifications = await prisma.notification.findMany({
      // Categories this person switched off in their notification settings are left out.
      where: { userId, isRead: false, ...inAppFilter(await preferencesFor(userId)) },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    return NextResponse.json(notifications);
  } catch (error) {
    console.error("Error fetching notifications:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * POST /api/notifications — send one person an in-app notification.
 *
 * This had no auth check at all, so anyone, signed in or not, could put any text in any
 * user's notification bell — a ready-made phishing channel. Nothing in the app calls it
 * (notifications are created on the server), so it is limited to people who manage users.
 */
const notificationInput = z.object({
  title: z.string().trim().min(1).max(191),
  message: z.string().trim().min(1).max(2_000),
  userId: z.coerce.number().int().positive(),
}).strict()

export async function POST(request: NextRequest) {
  const auth = await requireCan("users", "update");
  if (!auth.ok) return auth.response;
  const parsed = notificationInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid notification", fields: parsed.error.flatten().fieldErrors }, { status: 422 });
  }
  try {
    const recipient = await prisma.user.findUnique({ where: { id: parsed.data.userId }, select: { id: true } });
    if (!recipient) return NextResponse.json({ error: "User not found" }, { status: 404 });
    const notification = await prisma.notification.create({
      data: parsed.data,
      select: { id: true, title: true, message: true, userId: true, createdAt: true },
    });
    return NextResponse.json(notification, { status: 201 });
  } catch (error) {
    console.error("Error creating notification:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
