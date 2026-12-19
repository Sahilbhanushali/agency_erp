import { NextResponse, type NextRequest } from "next/server"
import type { Prisma } from "@prisma/client"
import { requireSession } from "@/lib/api-auth"
import { prisma } from "@/lib/prisma"
import { preferencesFor, preferencesPatchSchema, preferencesView } from "@/lib/notifications/preferences"

export const dynamic = "force-dynamic"
const NO_STORE = { "Cache-Control": "private, no-store" }

/** GET — the caller's own settings, defaults filled in. Only ever the caller's. */
export async function GET() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  try {
    return NextResponse.json(await preferencesView(auth.userId), { headers: NO_STORE })
  } catch (error) {
    console.error("[me/notification-preferences] load failed:", error)
    return NextResponse.json({ error: "Could not load your notification settings" }, { status: 500 })
  }
}

/** PATCH — change any subset; categories merge one by one, so one switch never resets another. */
export async function PATCH(request: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const parsed = preferencesPatchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid notification settings", fields: parsed.error.flatten().fieldErrors }, { status: 422 })
  }
  try {
    const current = await preferencesFor(auth.userId)
    const next = {
      ...current,
      ...parsed.data,
      categories: { ...current.categories, ...(parsed.data.categories ?? {}) },
      tones: { ...current.tones, ...(parsed.data.tones ?? {}) },
    }
    const prefs = next as unknown as Prisma.InputJsonValue
    await prisma.notificationPreference.upsert({
      where: { userId: auth.userId },
      create: { userId: auth.userId, prefs },
      update: { prefs },
    })
    return NextResponse.json(await preferencesView(auth.userId, next), { headers: NO_STORE })
  } catch (error) {
    console.error("[me/notification-preferences] save failed:", error)
    return NextResponse.json({ error: "Could not save your notification settings" }, { status: 500 })
  }
}

/** DELETE — back to the defaults. Uploaded sounds are kept (they have their own delete). */
export async function DELETE() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  try {
    await prisma.notificationPreference.deleteMany({ where: { userId: auth.userId } })
    return NextResponse.json(await preferencesView(auth.userId), { headers: NO_STORE })
  } catch (error) {
    console.error("[me/notification-preferences] reset failed:", error)
    return NextResponse.json({ error: "Could not reset your notification settings" }, { status: 500 })
  }
}
