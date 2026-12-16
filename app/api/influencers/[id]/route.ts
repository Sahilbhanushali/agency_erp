import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { can, requireCan } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { COLLAB_SELECT } from "@/lib/influencers/collabs"
import { contactFlags, influencerInput, influencerSelect, instagramUrlOf } from "@/lib/influencers/service"
import { prisma } from "@/lib/prisma"
import { updateSchemaOf } from "@/lib/validation/partial"

type Context = { params: Promise<{ id: string }> }

/** GET — one influencer with notes and collaborations. */
export async function GET(_request: NextRequest, { params }: Context) {
  const auth = await requireCan("influencers", "read")
  if (!auth.ok) return auth.response
  const { id } = await params
  try {
    const reveal = await can(auth.session, "influencers", "reveal")
    const influencer = await prisma.influencer.findUnique({
      where: { id },
      select: {
        ...influencerSelect(reveal),
        notes: true, createdAt: true,
        createdBy: { select: { id: true, name: true } },
        collaborations: { select: COLLAB_SELECT, orderBy: { createdAt: "desc" }, take: 100 },
      },
    })
    if (!influencer) return NextResponse.json({ error: "Influencer not found" }, { status: 404 })
    const flags = reveal ? {} : (await contactFlags([id])).get(id)
    return NextResponse.json({
      influencer: { ...influencer, ...flags, collaborations: influencer.collaborations.map((c) => ({ ...c, fee: c.fee?.toString() ?? null })) },
      canReveal: reveal,
    })
  } catch (error) {
    console.error("[influencers] get failed", error)
    return NextResponse.json({ error: "Could not load the influencer" }, { status: 500 })
  }
}

/** PATCH — edit details or move along the outreach pipeline. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const auth = await requireCan("influencers", "update")
  if (!auth.ok) return auth.response
  const { id } = await params
  const parsed = updateSchemaOf(influencerInput).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid details", fields: parsed.error.flatten().fieldErrors }, { status: 422 })
  const reveal = await can(auth.session, "influencers", "reveal")
  // Without reveal you cannot see contact details, so you cannot change them either.
  if (!reveal && ("phone" in parsed.data || "email" in parsed.data)) {
    return NextResponse.json({ error: "You can't change contact details without permission to see them" }, { status: 403 })
  }
  try {
    const data = { ...parsed.data, ...("handle" in parsed.data ? { instagramUrl: instagramUrlOf(parsed.data.handle) } : {}) }
    const updated = await prisma.influencer.update({ where: { id }, data, select: influencerSelect(reveal) })
    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") return NextResponse.json({ error: "Influencer not found" }, { status: 404 })
      if (error.code === "P2002") return NextResponse.json({ error: "Another influencer already has this Instagram username", fields: { handle: ["Already in the directory"] } }, { status: 409 })
    }
    console.error("[influencers] update failed", error)
    return NextResponse.json({ error: "Could not save the changes" }, { status: 500 })
  }
}

/** DELETE — removes the influencer and their collaboration records. Audited. */
export async function DELETE(_request: NextRequest, { params }: Context) {
  const auth = await requireCan("influencers", "delete")
  if (!auth.ok) return auth.response
  const { id } = await params
  try {
    const gone = await prisma.influencer.delete({ where: { id }, select: { id: true, name: true, handle: true, _count: { select: { collaborations: true } } } })
    await logAuditAction({ userId: String(auth.userId), action: "DELETE", entityType: "INFLUENCER", entityId: id, oldValues: JSON.stringify({ name: gone.name, handle: gone.handle, collaborations: gone._count.collaborations }) })
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return NextResponse.json({ error: "Influencer not found" }, { status: 404 })
    console.error("[influencers] delete failed", error)
    return NextResponse.json({ error: "Could not delete the influencer" }, { status: 500 })
  }
}
