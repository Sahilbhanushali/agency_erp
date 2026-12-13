import { redirect } from "next/navigation"

/** Mailboxes moved to Settings → Email (per-person mailboxes, templates, delivery log). */
export default function SmtpSettingsMoved() {
  redirect("/dashboard/settings/email")
}
