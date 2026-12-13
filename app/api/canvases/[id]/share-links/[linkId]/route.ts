import { NextRequest, NextResponse } from "next/server"
import { requireSession } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { canvasErrorResponse, logCanvasActivity, requireCanvas } from "@/lib/canvas/access"
import { prisma } from "@/lib/prisma"

type Context = { params: Promise<{ id: string; linkId: string }> }

/** DELETE — revoke a public link. It stops working at once; the row stays for the record. */
export async function DELETE(_request: NextRequest, { params }: Context) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id, linkId } = await params
  try {
    await requireCanvas(auth.session, auth.userId, id, "share")
    const result = await prisma.canvasShareLink.updateMany({ where: { id: linkId, canvasId: id, revokedAt: null }, data: { revokedAt: new Date() } })
    if (result.count === 0) return NextResponse.json({ error: "Link not found or already revoked" }, { status: 404 })
    await Promise.all([
      logCanvasActivity(id, auth.userId, "UNSHARED", "Revoked a public view link"),
      logAuditAction({ userId: String(auth.userId), action: "DELETE", entityType: "CANVAS_SHARE_LINK", entityId: linkId, oldValues: JSON.stringify({ canvasId: id }) }),
    ])
    return NextResponse.json({ ok: true })
  } catch (error) {
    return canvasErrorResponse(error, "share link")
  }
}
