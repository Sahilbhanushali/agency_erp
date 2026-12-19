import { NextResponse, type NextRequest } from "next/server"
import { requireSession } from "@/lib/api-auth"
import { prisma } from "@/lib/prisma"
import { MAX_NOTES, mayLinkTask, noteCreateSchema, NOTE_SELECT } from "@/lib/notes/sticky"

export const dynamic = "force-dynamic"

/** GET /api/me/notes — the caller's own sticky notes. Nobody else's, whatever their role. */
export async function GET() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  try {
    const notes = await prisma.stickyNote.findMany({ where: { userId: auth.userId }, orderBy: { createdAt: "asc" }, take: MAX_NOTES, select: NOTE_SELECT })
    return NextResponse.json({ notes }, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    console.error("[me/notes] list failed:", error)
    return NextResponse.json({ error: "Could not load your notes" }, { status: 500 })
  }
}

/** POST /api/me/notes — add a note, optionally about a task the caller may see. */
export async function POST(request: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const parsed = noteCreateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid note", fields: parsed.error.flatten().fieldErrors }, { status: 422 })
  try {
    const { taskId, ...data } = parsed.data
    if (taskId && !(await mayLinkTask(auth.session, auth.userId, taskId))) {
      return NextResponse.json({ error: "You can only attach notes to your own tasks" }, { status: 403 })
    }
    if ((await prisma.stickyNote.count({ where: { userId: auth.userId } })) >= MAX_NOTES) {
      return NextResponse.json({ error: `You have ${MAX_NOTES} notes — delete one to add another` }, { status: 409 })
    }
    const note = await prisma.stickyNote.create({ data: { ...data, taskId: taskId ?? null, userId: auth.userId }, select: NOTE_SELECT })
    return NextResponse.json(note, { status: 201 })
  } catch (error) {
    // A client-made id that already exists (anyone's): refuse rather than touch it.
    if ((error as { code?: string })?.code === "P2002") return NextResponse.json({ error: "That note already exists" }, { status: 409 })
    console.error("[me/notes] create failed:", error)
    return NextResponse.json({ error: "Could not add the note" }, { status: 500 })
  }
}
