import type { Tone } from "@/lib/ui/status-tone"

export const STATUS_LABEL: Record<string, string> = {
  NOT_APPROACHED: "Not approached",
  CONTACTED: "Contacted",
  NO_RESPONSE: "No response",
  IN_TALKS: "In talks",
  ONBOARDED: "Onboarded",
  NOT_SUITABLE: "Not suitable",
}
export const STATUS_TONE: Record<string, Tone> = {
  NOT_APPROACHED: "neutral",
  CONTACTED: "info",
  NO_RESPONSE: "warning",
  IN_TALKS: "info",
  ONBOARDED: "success",
  NOT_SUITABLE: "danger",
}
export const STATUS_ORDER = ["NOT_APPROACHED", "CONTACTED", "NO_RESPONSE", "IN_TALKS", "ONBOARDED", "NOT_SUITABLE"] as const

export const FIT_LABEL: Record<string, string> = { YES: "Good fit", MAYBE: "Maybe", NO: "Not a fit" }
export const FIT_TONE: Record<string, Tone> = { YES: "success", MAYBE: "warning", NO: "neutral" }

export const COLLAB_LABEL: Record<string, string> = {
  PROPOSED: "Proposed",
  CONFIRMED: "Confirmed",
  CONTENT_RECEIVED: "Content received",
  PUBLISHED: "Published",
  PAID: "Paid",
  CANCELLED: "Cancelled",
}
export const COLLAB_TONE: Record<string, Tone> = {
  PROPOSED: "neutral",
  CONFIRMED: "info",
  CONTENT_RECEIVED: "warning",
  PUBLISHED: "success",
  PAID: "success",
  CANCELLED: "neutral",
}

export const REACH_OPTIONS = [
  { value: "nano", label: "Nano · under 10K" },
  { value: "micro", label: "Micro · 10K–50K" },
  { value: "mid", label: "Mid · 50K–100K" },
  { value: "macro", label: "Macro · 100K–500K" },
  { value: "mega", label: "Mega · 500K+" },
] as const

/** 54800 → "54.8K", 1200000 → "1.2M". */
export function formatFollowers(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—"
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, "")}K`
  return String(n)
}

export const formatInr = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? null : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(v))

export interface InfluencerListItem {
  id: string
  name: string
  handle: string | null
  instagramUrl: string | null
  followers: number | null
  location: string | null
  niches: string | null
  realEstateFit: string | null
  status: string
  rateNote: string | null
  updatedAt: string
  phone?: string | null
  email?: string | null
  hasPhone?: boolean
  hasEmail?: boolean
  _count: { collaborations: number }
}
