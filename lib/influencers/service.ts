import { Prisma } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import type { InfluencerRow } from "./import"

export const STATUSES = ["NOT_APPROACHED", "CONTACTED", "NO_RESPONSE", "IN_TALKS", "ONBOARDED", "NOT_SUITABLE"] as const
export const FITS = ["YES", "MAYBE", "NO"] as const
export const COLLAB_STATUSES = ["PROPOSED", "CONFIRMED", "CONTENT_RECEIVED", "PUBLISHED", "PAID", "CANCELLED"] as const

const optText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().optional()

export const influencerInput = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(160),
    handle: z
      .string()
      .trim()
      .transform((v) => v.replace(/^@/, "").toLowerCase())
      .refine((v) => v === "" || /^[a-z0-9._]{1,30}$/.test(v), "Instagram usernames use letters, numbers, . and _ (max 30)")
      .transform((v) => v || null)
      .nullable()
      .optional(),
    followers: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
    phone: z.string().trim().max(40).refine((v) => v === "" || v.replace(/\D/g, "").length >= 7, "Enter a full phone number").transform((v) => v || null).nullable().optional(),
    email: z.string().trim().max(191).refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), "Enter a valid email").transform((v) => v.toLowerCase() || null).nullable().optional(),
    location: optText(120),
    niches: optText(300),
    realEstateFit: z.enum(FITS).nullable().optional(),
    status: z.enum(STATUSES).optional(),
    rateNote: optText(300),
    notes: optText(5_000),
  })
  .strict()

export const collabInput = z
  .object({
    title: z.string().trim().min(1, "Describe the collaboration").max(200),
    status: z.enum(COLLAB_STATUSES).optional(),
    fee: z.number().min(0).max(100_000_000).nullable().optional(),
    deliverables: optText(2_000),
    dueDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
    notes: optText(2_000),
    projectId: z.string().max(40).nullable().optional(),
    postId: z.string().max(40).nullable().optional(),
  })
  .strict()

export const instagramUrlOf = (handle: string | null | undefined) => (handle ? `https://www.instagram.com/${handle}/` : null)

/** Fields every list row carries; contact details only with influencers:reveal. */
export function influencerSelect(reveal: boolean) {
  return {
    id: true, name: true, handle: true, instagramUrl: true, followers: true, location: true, niches: true,
    realEstateFit: true, status: true, rateNote: true, updatedAt: true,
    phone: reveal, email: reveal,
    _count: { select: { collaborations: true } },
  } satisfies Prisma.InfluencerSelect
}

/** Without reveal, say whether contact details exist without exposing them. */
export async function contactFlags(ids: string[]) {
  if (ids.length === 0) return new Map<string, { hasPhone: boolean; hasEmail: boolean }>()
  const rows = await prisma.influencer.findMany({ where: { id: { in: ids } }, select: { id: true, phone: true, email: true } })
  return new Map(rows.map((r) => [r.id, { hasPhone: !!r.phone, hasEmail: !!r.email }]))
}

export const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(STATUSES).optional(),
  fit: z.enum(FITS).optional(),
  reach: z.enum(["nano", "micro", "mid", "macro", "mega"]).optional(),
  location: z.string().trim().max(120).optional(),
  sort: z.enum(["followers", "name", "updated"]).default("followers"),
  dir: z.enum(["asc", "desc"]).optional(),
})

/** Reach tiers as the industry names them. */
export const REACH: Record<string, { min?: number; max?: number }> = {
  nano: { max: 9_999 },
  micro: { min: 10_000, max: 49_999 },
  mid: { min: 50_000, max: 99_999 },
  macro: { min: 100_000, max: 499_999 },
  mega: { min: 500_000 },
}

export function listWhere(q: z.infer<typeof listQuery>, opts: { withStatus: boolean }): Prisma.InfluencerWhereInput {
  const and: Prisma.InfluencerWhereInput[] = []
  if (q.q) {
    const term = q.q.replace(/^@/, "")
    and.push({ OR: [{ name: { contains: term } }, { handle: { contains: term.toLowerCase() } }, { niches: { contains: term } }, { location: { contains: term } }] })
  }
  if (opts.withStatus && q.status) and.push({ status: q.status })
  if (q.fit) and.push({ realEstateFit: q.fit })
  if (q.location) and.push({ location: { contains: q.location } })
  if (q.reach) {
    const r = REACH[q.reach]
    and.push({ followers: { ...(r.min !== undefined ? { gte: r.min } : {}), ...(r.max !== undefined ? { lte: r.max } : {}) } })
  }
  return and.length ? { AND: and } : {}
}

export function listOrder(q: z.infer<typeof listQuery>): Prisma.InfluencerOrderByWithRelationInput[] {
  if (q.sort === "name") return [{ name: q.dir ?? "asc" }]
  if (q.sort === "updated") return [{ updatedAt: q.dir ?? "desc" }]
  return [{ followers: { sort: q.dir ?? "desc", nulls: "last" } }, { name: "asc" }]
}

// ── Import ────────────────────────────────────────────────────────────────────────────

type Existing = { id: string; name: string; handle: string | null; phone: string | null } & Partial<Record<keyof InfluencerRow, unknown>>
const FILLABLE = ["followers", "phone", "email", "location", "niches", "realEstateFit", "rateNote", "notes", "instagramUrl"] as const

/** Later duplicates of the same handle fill the gaps of the first, rather than being lost. */
function mergeInFile(rows: InfluencerRow[]) {
  const byHandle = new Map<string, InfluencerRow>()
  const out: InfluencerRow[] = []
  let merged = 0
  for (const row of rows) {
    const key = row.handle ?? (row.phone ? `phone:${row.phone}` : null)
    const first = key ? byHandle.get(key) : undefined
    if (!first) {
      if (key) byHandle.set(key, row)
      out.push(row)
      continue
    }
    merged++
    for (const f of FILLABLE) if (first[f] == null && row[f] != null) (first as unknown as Record<string, unknown>)[f] = row[f]
    if (row.notes && first.notes && !first.notes.includes(row.notes)) first.notes = `${first.notes}\n${row.notes}`.slice(0, 5_000)
    if (!first.status && row.status) first.status = row.status
  }
  return { rows: out, merged }
}

export interface ImportPlan {
  create: InfluencerRow[]
  update: { id: string; name: string; data: Prisma.InfluencerUpdateInput }[]
  unchanged: number
  mergedInFile: number
}

/**
 * Decides what an import would do. Existing influencers are matched by Instagram handle,
 * then by phone; for those only EMPTY fields are filled — nothing anyone edited in the
 * app is overwritten by the sheet.
 */
export async function planImport(rows: InfluencerRow[]): Promise<ImportPlan> {
  const { rows: unique, merged } = mergeInFile(rows)
  const handles = unique.map((r) => r.handle).filter((h): h is string => !!h)
  const phones = unique.filter((r) => !r.handle && r.phone).map((r) => r.phone!)
  const existing = (await prisma.influencer.findMany({
    where: { OR: [{ handle: { in: handles } }, { phone: { in: phones } }] },
    select: { id: true, name: true, handle: true, phone: true, followers: true, email: true, location: true, niches: true, realEstateFit: true, rateNote: true, notes: true, instagramUrl: true },
  })) as Existing[]
  const byHandle = new Map(existing.filter((e) => e.handle).map((e) => [e.handle!, e]))
  const byPhone = new Map(existing.filter((e) => e.phone).map((e) => [e.phone!, e]))

  const plan: ImportPlan = { create: [], update: [], unchanged: 0, mergedInFile: merged }
  for (const row of unique) {
    const match = (row.handle && byHandle.get(row.handle)) || (!row.handle && row.phone ? byPhone.get(row.phone) : undefined)
    if (!match) { plan.create.push(row); continue }
    const data: Record<string, unknown> = {}
    for (const f of FILLABLE) if (match[f] == null && row[f] != null) data[f] = row[f]
    if (Object.keys(data).length) plan.update.push({ id: match.id, name: match.name, data })
    else plan.unchanged++
  }
  return plan
}

export async function applyImport(plan: ImportPlan, userId: number) {
  await prisma.$transaction(
    async (tx) => {
      if (plan.create.length) {
        await tx.influencer.createMany({
          data: plan.create.map((r) => ({ ...r, status: r.status ?? "NOT_APPROACHED", createdById: userId })),
          skipDuplicates: true, // a handle added by someone else mid-import is left as they made it
        })
      }
      for (const u of plan.update) await tx.influencer.update({ where: { id: u.id }, data: u.data })
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 30_000 },
  )
}
