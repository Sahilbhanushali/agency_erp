import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

/**
 * Deactivated people cannot be given new work.
 *
 * Every route that assigns someone — a task, a post, a project, a lead, a chat — names
 * people by id. The pickers already hide deactivated accounts (/api/users), but a stale
 * screen, a saved form or a hand-made request can still send one, and nothing stopped
 * it: the work then belonged to someone who cannot sign in. Call this before writing.
 *
 * Existing assignments are left alone — history keeps its attribution, and an edit that
 * keeps an already-assigned deactivated person is allowed (`keep`), so a form that
 * re-sends the current team does not fail just because someone left. Only *adding*
 * a deactivated person is refused.
 */
export class InactiveUserError extends Error {
  constructor(public names: string[]) {
    super(
      names.length === 1
        ? `${names[0]} is deactivated and can't be assigned`
        : `${names.join(", ")} are deactivated and can't be assigned`,
    )
  }
}

/** Ids that do not exist or are deactivated, after dropping the ones in `keep`. */
export async function inactiveAmong(ids: Iterable<number | null | undefined>, keep: Iterable<number> = []) {
  const kept = new Set(keep)
  const wanted = [...new Set([...ids].filter((id): id is number => Number.isInteger(id) && !kept.has(id as number)))]
  if (wanted.length === 0) return []
  const users = await prisma.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, email: true, isActive: true } })
  const found = new Map(users.map((u) => [u.id, u]))
  return wanted
    .map((id) => found.get(id) ?? { id, name: null, email: `user #${id}`, isActive: false })
    .filter((u) => !u.isActive)
}

/** Throws InactiveUserError if any newly named person is missing or deactivated. */
export async function assertActiveUsers(ids: Iterable<number | null | undefined>, keep: Iterable<number> = []) {
  const bad = await inactiveAmong(ids, keep)
  if (bad.length) throw new InactiveUserError(bad.map((u) => u.name ?? u.email))
}

/** Same check, answered as the 422 a route returns; null when everyone is active. */
export async function inactiveUsersResponse(ids: Iterable<number | null | undefined>, keep: Iterable<number> = []) {
  const bad = await inactiveAmong(ids, keep)
  if (bad.length === 0) return null
  return NextResponse.json({ error: new InactiveUserError(bad.map((u) => u.name ?? u.email)).message }, { status: 422 })
}
