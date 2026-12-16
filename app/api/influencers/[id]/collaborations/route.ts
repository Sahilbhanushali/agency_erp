import { NextRequest, NextResponse } from "next/server"
import { requireCan } from "@/lib/api-auth"
import { collabInput } from "@/lib/influencers/service"
import { prisma } from "@/lib/prisma"
import { COLLAB_SELECT, linkErrorResponse, resolveLinks } from "@/lib/influencers/collabs"

type Context = { params: Promise<{ id: string }> }

/** POST — record a collaboration with this influencer. */
export async function POST(request: NextRequest, { params }: Context) {
  const auth = await requireCan("influencers", "update")
  if (!auth.ok) return auth.response
  const { id } = await params
  const parsed = collabInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid details", fields: parsed.error.flatten().fieldErrors }, { status: 422 })
  try {
    if (!(await prisma.influencer.count({ where: { id } }))) return NextResponse.json({ error: "Influencer not found" }, { status: 404 })
    const links = await resolveLinks(auth.session, auth.userId, parsed.data)
    const { dueDate, projectId: _p, postId: _q, ...rest } = parsed.data
    const created = await prisma.influencerCollaboration.create({
      data: { ...rest, ...links, influencerId: id, dueDate: dueDate ? new Date(dueDate) : null, createdById: auth.userId },
      select: COLLAB_SELECT,
    })
    // Working with someone moves them along the pipeline.
    await prisma.influencer.updateMany({ where: { id, status: { in: ["NOT_APPROACHED", "CONTACTED", "NO_RESPONSE", "IN_TALKS"] } }, data: { status: created.status === "PROPOSED" ? "IN_TALKS" : "ONBOARDED" } })
    return NextResponse.json({ ...created, fee: created.fee?.toString() ?? null }, { status: 201 })
  } catch (error) {
    return linkErrorResponse(error, "collaboration")
  }
}
