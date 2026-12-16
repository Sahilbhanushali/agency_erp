import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { can, requireCan } from "@/lib/api-auth"
import { contactFlags, influencerInput, influencerSelect, instagramUrlOf, listOrder, listQuery, listWhere } from "@/lib/influencers/service"
import { paginated, parsePagination } from "@/lib/pagination"
import { prisma } from "@/lib/prisma"

/** GET — the directory, filtered, sorted and paged on the server, with per-status counts. */
export async function GET(request: NextRequest) {
  const auth = await requireCan("influencers", "read")
  if (!auth.ok) return auth.response
  const sp = request.nextUrl.searchParams
  const parsed = listQuery.safeParse(Object.fromEntries([...sp].filter(([, v]) => v !== "")))
  if (!parsed.success) return NextResponse.json({ error: "Invalid filters" }, { status: 400 })
  const page = parsePagination(sp.has("page") ? sp : new URLSearchParams({ page: "1", pageSize: sp.get("pageSize") ?? "20" }))!

  try {
    const reveal = await can(auth.session, "influencers", "reveal")
    const where = listWhere(parsed.data, { withStatus: true })
    const [items, total, byStatus] = await Promise.all([
      prisma.influencer.findMany({ where, select: influencerSelect(reveal), orderBy: listOrder(parsed.data), skip: page.skip, take: page.take }),
      prisma.influencer.count({ where }),
      // Counts ignore the status filter, so the status chips show what each would give.
      prisma.influencer.groupBy({ by: ["status"], where: listWhere(parsed.data, { withStatus: false }), _count: { _all: true } }),
    ])
    const flags = reveal ? null : await contactFlags(items.map((i) => i.id))
    return NextResponse.json({
      ...paginated(items.map((i) => ({ ...i, ...(flags?.get(i.id) ?? {}) })), total, page),
      statusCounts: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
      canReveal: reveal,
    })
  } catch (error) {
    console.error("[influencers] list failed", error)
    return NextResponse.json({ error: "Could not load influencers" }, { status: 500 })
  }
}

/** POST — add one influencer. */
export async function POST(request: NextRequest) {
  const auth = await requireCan("influencers", "create")
  if (!auth.ok) return auth.response
  const parsed = influencerInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid details", fields: parsed.error.flatten().fieldErrors }, { status: 422 })
  try {
    const reveal = await can(auth.session, "influencers", "reveal")
    const created = await prisma.influencer.create({
      data: { ...parsed.data, instagramUrl: instagramUrlOf(parsed.data.handle), createdById: auth.userId },
      select: influencerSelect(reveal),
    })
    return NextResponse.json(created, { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "An influencer with this Instagram username already exists", fields: { handle: ["Already in the directory"] } }, { status: 409 })
    }
    console.error("[influencers] create failed", error)
    return NextResponse.json({ error: "Could not add the influencer" }, { status: 500 })
  }
}
