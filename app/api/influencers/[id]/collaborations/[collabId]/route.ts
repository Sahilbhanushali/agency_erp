import { NextRequest, NextResponse } from "next/server"
import { requireCan } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { collabInput } from "@/lib/influencers/service"
import { prisma } from "@/lib/prisma"
import { COLLAB_SELECT, linkErrorResponse, resolveLinks } from "@/lib/influencers/collabs"
import { updateSchemaOf } from "@/lib/validation/partial"

type Context = { params: Promise<{ id: string; collabId: string }> }

/** PATCH — update a collaboration (status, fee, links…). */
export async function PATCH(request: NextRequest, { params }: Context) {
  const auth = await requireCan("influencers", "update")
  if (!auth.ok) return auth.response
  const { id, collabId } = await params
  const parsed = updateSchemaOf(collabInput).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid details", fields: parsed.error.flatten().fieldErrors }, { status: 422 })
  try {
    const current = await prisma.influencerCollaboration.findFirst({ where: { id: collabId, influencerId: id }, select: { projectId: true, postId: true } })
    if (!current) return NextResponse.json({ error: "Collaboration not found" }, { status: 404 })
    const { dueDate, projectId, postId, ...rest } = parsed.data
    const relinking = "projectId" in parsed.data || "postId" in parsed.data
    const links = relinking
      ? await resolveLinks(auth.session, auth.userId, { projectId: "projectId" in parsed.data ? projectId : current.projectId, postId: "postId" in parsed.data ? postId : current.postId })
      : {}
    const updated = await prisma.influencerCollaboration.update({
      where: { id: collabId },
      data: { ...rest, ...links, ...("dueDate" in parsed.data ? { dueDate: dueDate ? new Date(dueDate) : null } : {}) },
      select: COLLAB_SELECT,
    })
    if (updated.status !== "PROPOSED" && updated.status !== "CANCELLED") {
      await prisma.influencer.updateMany({ where: { id, status: { not: "ONBOARDED" } }, data: { status: "ONBOARDED" } })
    }
    return NextResponse.json({ ...updated, fee: updated.fee?.toString() ?? null })
  } catch (error) {
    return linkErrorResponse(error, "collaboration")
  }
}

/** DELETE — remove a collaboration record. Audited. */
export async function DELETE(_request: NextRequest, { params }: Context) {
  const auth = await requireCan("influencers", "update")
  if (!auth.ok) return auth.response
  const { id, collabId } = await params
  try {
    const result = await prisma.influencerCollaboration.deleteMany({ where: { id: collabId, influencerId: id } })
    if (!result.count) return NextResponse.json({ error: "Collaboration not found" }, { status: 404 })
    await logAuditAction({ userId: String(auth.userId), action: "DELETE", entityType: "INFLUENCER_COLLABORATION", entityId: collabId, oldValues: JSON.stringify({ influencerId: id }) })
    return NextResponse.json({ ok: true })
  } catch (error) {
    return linkErrorResponse(error, "collaboration")
  }
}
