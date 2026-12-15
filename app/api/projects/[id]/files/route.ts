import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"

export const dynamic = "force-dynamic"

const query = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(6).max(60).default(24),
  search: z.string().trim().max(100).optional(),
  kind: z.enum(["all", "deliverable", "reference"]).default("all"),
})

/** Files attached to the project's posts (designs, references, links), newest first, paged. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireCan("projects", "read")
  if (!auth.ok) return auth.response
  const { id } = await context.params
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: "Invalid query" }, { status: 422 })
  const { page, pageSize, search, kind } = parsed.data
  const where = {
    post: { projectId: id },
    ...(kind === "deliverable" ? { isReference: false } : kind === "reference" ? { isReference: true } : {}),
    ...(search ? { OR: [{ filename: { contains: search } }, { post: { title: { contains: search } } }] } : {}),
  }
  try {
    const [files, total] = await Promise.all([
      prisma.asset.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, filename: true, url: true, type: true, size: true, createdAt: true, isReference: true, isEdited: true,
          uploadedBy: { select: { id: true, name: true } },
          post: { select: { id: true, title: true } },
        },
      }),
      prisma.asset.count({ where }),
    ])
    return NextResponse.json({ files, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) })
  } catch (error) {
    console.error("[projects/files] failed:", error)
    return NextResponse.json({ error: "Could not load files" }, { status: 500 })
  }
}
