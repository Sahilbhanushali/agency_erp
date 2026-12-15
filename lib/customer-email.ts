import { formatReadableDate } from "./export-link"
import { sendTemplate } from "@/lib/mail/send"

/**
 * "Content ready for review" email to a client, with the Export Link and its password.
 * Wording: Settings → Email → "Content ready for client review". Sent from the mailbox of
 * the person who created the link when they have one (so the client can reply to them),
 * else the organization mailbox. Never throws: the dashboard shows the password for manual
 * sharing whenever the email could not go out.
 */

interface SendConfirmationEmailParams {
  clientEmail: string
  clientName: string
  projectName: string
  confirmationUrl: string
  password: string
  linkExpiresAt?: Date | string | null
  passwordExpiresAt?: Date | string | null
  companyName?: string | null
  month?: number | null
  year?: number | null
  userId?: number | null
}

const MONTH_NAMES = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

export async function sendConfirmationLinkEmail(p: SendConfirmationEmailParams): Promise<{ success: boolean; message: string }> {
  if (!p.clientEmail || !p.clientEmail.includes("@")) {
    return { success: false, message: "No valid client email address provided." }
  }
  const linkExpires = p.linkExpiresAt ? formatReadableDate(p.linkExpiresAt) : "no expiry"
  try {
    const result = await sendTemplate({
      key: "client.review_link",
      to: [{ email: p.clientEmail, name: p.clientName }],
      actorId: p.userId ?? null,
      entity: { type: "ExportLink", id: p.confirmationUrl.split("/").pop() ?? "" },
      vars: {
        clientName: p.clientName,
        projectName: p.projectName,
        period: p.month && p.year ? `${MONTH_NAMES[p.month]} ${p.year}` : "",
        reviewUrl: p.confirmationUrl,
        password: p.password,
        linkExpires,
        passwordExpires: p.passwordExpiresAt ? formatReadableDate(p.passwordExpiresAt) : linkExpires,
      },
    })
    if (result.sent) return { success: true, message: `Email sent successfully to ${p.clientEmail}` }
    return {
      success: false,
      message: result.skipped
        ? "The client review email is turned off in Settings → Email. Share the password shown here manually."
        : `The email could not be sent (${result.errors[0] ?? "no working mailbox"}). Share the password shown here manually.`,
    }
  } catch (error) {
    console.error("[customer-email] failed:", error)
    return { success: false, message: "The email could not be sent. Share the password shown here manually." }
  }
}
