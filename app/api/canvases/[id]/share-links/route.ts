import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireSession } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { canvasErrorResponse, logCanvasActivity, requireCanvas } from "@/lib/canvas/access"
import { boardShareUrl, newShareToken } from "@/lib/canvas/share-links"
import { prisma } from "@/lib/prisma"

type Context = { params: Promise<{ id: string }> }

const createSchema = z.object({ expiresInDays: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(90)]).nullable().default(30) }).strict()

const LINK_SELECT = {
  id: true, tokenHint: true, expiresAt: true, revokedAt: true, createdAt: true, lastViewedAt: true, viewCount: true,
  createdBy: { select: { id: true, name: true } },
} as const

/** GET — this board's public links (never the tokens: those are shown once, at creation). */
export async function GET(_request: NextRequest, { params }: Context) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id } = await params
  try {
    await requireCanvas(auth.session, auth.userId, id, "share")
    const links = await prisma.canvasShareLink.findMany({ where: { canvasId: id }, select: LINK_SELECT, orderBy: { createdAt: "desc" }, take: 50 })
    return NextResponse.json({ links })
  } catch (error) {
    return canvasErrorResponse(error, "share links")
  }
}

/** POST — a new public, view-only link. The response carries the URL once. */
export async function POST(request: NextRequest, { params }: Context) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id } = await params
  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: "Choose how long the link should work" }, { status: 422 })

  try {
    await requireCanvas(auth.session, auth.userId, id, "share")
    const active = await prisma.canvasShareLink.count({ where: { canvasId: id, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } })
    if (active >= 10) return NextResponse.json({ error: "This board already has 10 working links. Revoke one first." }, { status: 409 })

    const { token, tokenHash, tokenHint } = newShareToken()
    const days = parsed.data.expiresInDays
    const link = await prisma.canvasShareLink.create({
      data: { canvasId: id, tokenHash, tokenHint, createdById: auth.userId, expiresAt: days ? new Date(Date.now() + days * 86_400_000) : null },
      select: LINK_SELECT,
    })
    await Promise.all([
      logCanvasActivity(id, auth.userId, "SHARED", `Created a public view link${days ? ` (expires in ${days} day${days === 1 ? "" : "s"})` : " (no expiry)"}`),
      logAuditAction({ userId: String(auth.userId), action: "CREATE", entityType: "CANVAS_SHARE_LINK", entityId: link.id, newValues: JSON.stringify({ canvasId: id, expiresAt: link.expiresAt }) }),
    ])
    return NextResponse.json({ link, url: boardShareUrl(token, request.headers.get("origin") ?? request.nextUrl.origin) }, { status: 201 })
  } catch (error) {
    return canvasErrorResponse(error, "share link")
  }
}
