import type { Session } from "next-auth"
import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { can, contentScope, requireSession } from "@/lib/api-auth"
import { postsAttachedTo } from "@/lib/posts/workflow"

/**
 * Who may use a project's content calendar. Same two layers as everything else:
 * the permission (module:action), then scope — someone without company-wide content
 * access only sees projects they manage, are on, or have posts in. A project they
 * cannot see is a 404, never a 403, so its existence does not leak.
 */
export async function projectVisible(session: Session, userId: number, projectId: string) {
  if ((await contentScope(session)) === "all") {
    return (await prisma.project.count({ where: { id: projectId } })) > 0
  }
  const count = await prisma.project.count({
    where: {
      id: projectId,
      OR: [
        { managerId: userId },
        { assignedUsers: { some: { id: userId } } },
        { posts: { some: postsAttachedTo(userId, session.user?.email) } },
      ],
    },
  })
  return count > 0
}

type Gate = { ok: true; session: Session; userId: number } | { ok: false; response: NextResponse }

/** Signed in, holding `module:action`, and able to see the project. */
export async function requireProjectAccess(projectId: string, module: string, action: string): Promise<Gate> {
  const auth = await requireSession()
  if (!auth.ok) return auth
  if (!(await can(auth.session, module, action))) {
    return { ok: false, response: NextResponse.json({ error: "You do not have permission to do this" }, { status: 403 }) }
  }
  if (!(await projectVisible(auth.session, auth.userId, projectId))) {
    return { ok: false, response: NextResponse.json({ error: "Project not found" }, { status: 404 }) }
  }
  return { ok: true, session: auth.session, userId: auth.userId }
}

/** Validation failure as the API answers it everywhere: 422 with field messages. */
export const invalid = (error: { flatten: () => { fieldErrors: Record<string, string[] | undefined>; formErrors: string[] } }) => {
  const flat = error.flatten()
  const first = flat.formErrors[0] ?? Object.values(flat.fieldErrors).flat()[0] ?? "Invalid input"
  return NextResponse.json({ error: first, fields: flat.fieldErrors }, { status: 422 })
}

export const serverError = (where: string, error: unknown, message: string) => {
  console.error(`[content-calendar] ${where}:`, error)
  return NextResponse.json({ error: message }, { status: 500 })
}
