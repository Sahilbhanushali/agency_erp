import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { readFileForKey } from "@/lib/chat/storage"
import { resolveShareToken } from "@/lib/canvas/share-links"
import { prisma } from "@/lib/prisma"

type Context = { params: Promise<{ token: string }> }

const keySchema = z.string().regex(/^\d{4}\/\d{2}\/[0-9a-f-]{36}\.(jpg|png|gif|webp)$/)
const TYPES = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" } as const

/**
 * GET ?key= — an uploaded image on a publicly shared board. Token-authenticated: the link
 * must be live and a visible element of that board must use the key.
 */
export async function GET(request: NextRequest, { params }: Context) {
  const { token } = await params
  const key = keySchema.safeParse(request.nextUrl.searchParams.get("key"))
  if (!key.success) return NextResponse.json({ error: "Not found" }, { status: 404 })
  try {
    const link = await resolveShareToken(token)
    if (!link) return NextResponse.json({ error: "This link has expired or been revoked" }, { status: 404 })
    const elements = await prisma.canvasElement.findMany({
      where: { canvasId: link.canvasId, type: "IMAGE", data: { path: "$.storageKey", equals: key.data } },
      select: { data: true },
      take: 5,
    })
    if (!elements.some((e) => (e.data as { hidden?: unknown }).hidden !== true)) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const file = await readFileForKey(key.data).catch(() => null)
    if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return new NextResponse(new Uint8Array(file.data), {
      headers: {
        "Content-Type": TYPES[key.data.split(".").pop() as keyof typeof TYPES] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Referrer-Policy": "no-referrer",
      },
    })
  } catch (error) {
    console.error("[share/board/images]", error)
    return NextResponse.json({ error: "Could not load the image" }, { status: 500 })
  }
}
