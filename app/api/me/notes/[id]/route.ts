import { NextResponse, type NextRequest } from "next/server"
import { requireSession } from "@/lib/api-auth"
import { prisma } from "@/lib/prisma"
import { mayLinkTask, noteUpdateSchema, NOTE_SELECT } from "@/lib/notes/sticky"

export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ id: string }> }

/** PATCH /api/me/notes/:id — edit, move, recolour or fold one of the caller's notes. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id } = await params
  const parsed = noteUpdateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid note", fields: parsed.error.flatten().fieldErrors }, { status: 422 })
  try {
    // Someone else's note answers exactly like a missing one.
    const owned = await prisma.stickyNote.findFirst({ where: { id, userId: auth.userId }, select: { id: true } })
    if (!owned) return NextResponse.json({ error: "Note not found" }, { status: 404 })
    const { taskId, ...data } = parsed.data
    if (taskId && !(await mayLinkTask(auth.session, auth.userId, taskId))) {
      return NextResponse.json({ error: "You can only attach notes to your own tasks" }, { status: 403 })
    }
    const note = await prisma.stickyNote.update({ where: { id }, data: { ...data, ...(taskId !== undefined ? { taskId } : {}) }, select: NOTE_SELECT })
    return NextResponse.json(note)
  } catch (error) {
    console.error("[me/notes] update failed:", error)
    return NextResponse.json({ error: "Could not save the note" }, { status: 500 })
  }
}

/** DELETE /api/me/notes/:id — remove one of the caller's notes. */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id } = await params
  try {
    const { count } = await prisma.stickyNote.deleteMany({ where: { id, userId: auth.userId } })
    if (!count) return NextResponse.json({ error: "Note not found" }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[me/notes] delete failed:", error)
    return NextResponse.json({ error: "Could not delete the note" }, { status: 500 })
  }
}
