import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { requireSession } from "@/lib/api-auth"
import { prisma } from "@/lib/prisma"
import { ALERT_KINDS, CUSTOM_SOUND_MAX_BYTES } from "@/lib/notifications/preferences"

export const dynamic = "force-dynamic"

/**
 * The caller's own alert sound for one kind (?kind=normal|urgent).
 *
 *   GET    → the audio, to the owner only
 *   POST   → multipart `file`: replace it (≤ 1 MB, MP3 / WAV / OGG / WebM / M4A)
 *   DELETE → remove it; that kind falls back to a built-in tone
 *
 * The type is decided from the file's own bytes, never from the name or the browser's
 * claim, and served with that type and `nosniff`, so an upload can never be served back
 * as HTML or script.
 */

const kindSchema = z.enum(ALERT_KINDS)

function sniff(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
  if (b.length < 12) return null
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "audio/wav"
  if (ascii(0, 4) === "OggS") return "audio/ogg"
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm"
  if (ascii(4, 8) === "ftyp") return "audio/mp4"
  if (ascii(0, 3) === "ID3") return "audio/mpeg"
  // A bare MPEG audio frame (MP3) or ADTS (AAC) sync word.
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return (b[1] & 0x06) === 0 ? "audio/aac" : "audio/mpeg"
  return null
}

const kindOf = (request: NextRequest) => kindSchema.safeParse(request.nextUrl.searchParams.get("kind"))

export async function GET(request: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const kind = kindOf(request)
  if (!kind.success) return NextResponse.json({ error: "kind must be normal or urgent" }, { status: 422 })
  try {
    const sound = await prisma.notificationSound.findUnique({
      where: { userId_kind: { userId: auth.userId, kind: kind.data } },
      select: { data: true, mime: true, size: true },
    })
    if (!sound) return NextResponse.json({ error: "No custom sound" }, { status: 404 })
    return new NextResponse(new Uint8Array(sound.data), {
      headers: {
        "Content-Type": sound.mime,
        "Content-Length": String(sound.size),
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        // The URL carries ?v=<version>, so a replaced sound is a new URL.
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    })
  } catch (error) {
    console.error("[me/notification-sound] read failed:", error)
    return NextResponse.json({ error: "Could not load your sound" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const kind = kindOf(request)
  if (!kind.success) return NextResponse.json({ error: "kind must be normal or urgent" }, { status: 422 })

  // Refuse an oversized body before reading it, when the client says how big it is.
  const declared = Number(request.headers.get("content-length") ?? 0)
  if (declared > CUSTOM_SOUND_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "That file is over 1 MB. Use a shorter clip." }, { status: 413 })
  }

  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose an audio file" }, { status: 422 })
  if (file.size === 0) return NextResponse.json({ error: "That file is empty" }, { status: 422 })
  if (file.size > CUSTOM_SOUND_MAX_BYTES) {
    return NextResponse.json({ error: "That file is over 1 MB. Use a shorter clip." }, { status: 413 })
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = sniff(bytes)
  if (!mime) {
    return NextResponse.json({ error: "That isn't an audio file we can play. Use MP3, WAV, OGG, WebM or M4A." }, { status: 415 })
  }
  const name = (file.name || "sound").replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(0, 120) || "sound"

  try {
    const saved = await prisma.notificationSound.upsert({
      where: { userId_kind: { userId: auth.userId, kind: kind.data } },
      create: { userId: auth.userId, kind: kind.data, name, mime, size: bytes.length, data: Buffer.from(bytes) },
      update: { name, mime, size: bytes.length, data: Buffer.from(bytes) },
      select: { name: true, size: true, updatedAt: true },
    })
    return NextResponse.json(
      { kind: kind.data, name: saved.name, size: saved.size, version: String(saved.updatedAt.getTime()) },
      { status: 201 },
    )
  } catch (error) {
    console.error("[me/notification-sound] save failed:", error)
    return NextResponse.json({ error: "Could not save your sound" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const kind = kindOf(request)
  if (!kind.success) return NextResponse.json({ error: "kind must be normal or urgent" }, { status: 422 })
  try {
    const { count } = await prisma.notificationSound.deleteMany({ where: { userId: auth.userId, kind: kind.data } })
    if (count === 0) return NextResponse.json({ error: "No custom sound" }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[me/notification-sound] delete failed:", error)
    return NextResponse.json({ error: "Could not remove your sound" }, { status: 500 })
  }
}
