import { z } from "zod"

/** What a project is. Only social-media projects plan monthly posts. */
export const PROJECT_TYPES = ["SOCIAL_MEDIA", "WEBSITE", "BRANDING", "PERFORMANCE_MARKETING", "VIDEO_PRODUCTION", "OTHER"] as const
export type ProjectType = (typeof PROJECT_TYPES)[number]

export const PROJECT_TYPE_LABEL: Record<ProjectType, string> = {
  SOCIAL_MEDIA: "Social media",
  WEBSITE: "Website",
  BRANDING: "Logo & branding",
  PERFORMANCE_MARKETING: "Performance marketing",
  VIDEO_PRODUCTION: "Video production",
  OTHER: "Other",
}

export const PROJECT_TYPE_HINT: Record<ProjectType, string> = {
  SOCIAL_MEDIA: "Monthly posts, reels and stories with content targets.",
  WEBSITE: "Design and build a site — tracked through tasks.",
  BRANDING: "Logo, identity or brand kit — tracked through tasks.",
  PERFORMANCE_MARKETING: "Paid ads and campaigns — tracked through tasks.",
  VIDEO_PRODUCTION: "Shoots and edits — tracked through tasks.",
  OTHER: "Any other one-off job — tracked through tasks.",
}

/** True when the project plans posts against monthly targets. */
export const plansPosts = (type: string | null | undefined) => !type || type === "SOCIAL_MEDIA"

export const projectTypeSchema = z.enum(PROJECT_TYPES)

/** Optional agreed price; blank means none. Rejects negatives and junk. */
export const budgetSchema = z
  .union([z.string(), z.number(), z.null()])
  .transform((v, ctx) => {
    if (v === null || v === "") return null
    const n = typeof v === "number" ? v : Number(v)
    if (!Number.isFinite(n) || n < 0 || n > 9_999_999_999) {
      ctx.addIssue({ code: "custom", message: "Enter the budget in rupees" })
      return z.NEVER
    }
    return Math.round(n * 100) / 100
  })

export const CLIENT_ENGAGEMENTS = ["RETAINER", "ONE_TIME"] as const
export const CLIENT_ENGAGEMENT_LABEL: Record<(typeof CLIENT_ENGAGEMENTS)[number], string> = {
  RETAINER: "Retainer",
  ONE_TIME: "One-time project",
}
