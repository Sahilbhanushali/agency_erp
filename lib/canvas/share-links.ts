import { createHash, randomBytes } from "crypto"
import { getConfirmBaseUrl } from "@/lib/export-link"
import { prisma } from "@/lib/prisma"

/**
 * Public, read-only board links. The token is a credential: 32 random bytes, shown once
 * when the link is created; only its SHA-256 is stored, so a database leak does not
 * hand out working links. Links can expire and can be revoked.
 */
export const hashShareToken = (token: string) => createHash("sha256").update(token).digest("hex")

export function newShareToken() {
  const token = randomBytes(32).toString("base64url")
  return { token, tokenHash: hashShareToken(token), tokenHint: token.slice(-6) }
}

/** Shape check before touching the database: a 43-char base64url string. */
export const isShareTokenShape = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token)

/** The public URL for a token (share subdomain when there is one). */
export function boardShareUrl(token: string, requestOrigin?: string | null) {
  const base = getConfirmBaseUrl(requestOrigin)
  try {
    if (new URL(base).hostname.startsWith("share.")) return `${base}/board/${token}`
  } catch {}
  return `${base}/share/board/${token}`
}

/** The board a live token opens, or null when it is unknown, revoked or expired. */
export async function resolveShareToken(token: string, opts: { countView?: boolean } = {}) {
  if (!isShareTokenShape(token)) return null
  const link = await prisma.canvasShareLink.findUnique({
    where: { tokenHash: hashShareToken(token) },
    select: { id: true, canvasId: true, expiresAt: true, revokedAt: true },
  })
  if (!link || link.revokedAt || (link.expiresAt && link.expiresAt <= new Date())) return null
  if (opts.countView) {
    // Best effort; a failed counter must not block the page.
    await prisma.canvasShareLink
      .update({ where: { id: link.id }, data: { viewCount: { increment: 1 }, lastViewedAt: new Date() } })
      .catch(() => null)
  }
  return link
}

/**
 * What a public viewer may see: the board's look and its visible items. Nothing about people.
 * Hidden items are excluded in SQL, not in JS, so the unfiltered list is never even loaded
 * into the request (React's dev tooling serialises awaited values into the page).
 */
export async function publicBoard(canvasId: string) {
  const [canvas, visible] = await Promise.all([
    prisma.canvas.findUnique({
      where: { id: canvasId },
      select: {
        id: true, title: true, description: true, kind: true, background: true, width: true, height: true, updatedAt: true,
        client: { select: { name: true } },
      },
    }),
    prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM canvas_elements
      WHERE canvasId = ${canvasId}
        AND COALESCE(JSON_EXTRACT(data, '$.hidden'), 'false') <> 'true'`,
  ])
  if (!canvas) return null
  const elements = visible.length
    ? await prisma.canvasElement.findMany({
        where: { canvasId, id: { in: visible.map((v) => v.id) } },
        select: { id: true, type: true, x: true, y: true, width: true, height: true, z: true, data: true },
        orderBy: { z: "asc" },
      })
    : []
  return { ...canvas, updatedAt: canvas.updatedAt.toISOString(), elements }
}
