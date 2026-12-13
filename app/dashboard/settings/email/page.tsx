import type { Metadata } from "next"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can } from "@/lib/api-auth"
import EmailSettings from "@/components/settings/email/email-settings"

export const metadata: Metadata = { title: "Email settings" }

/** Settings → Email: mailboxes, editable templates and the delivery log. (settings:read is checked by the layout.) */
export default async function EmailSettingsPage() {
  const session = await getServerSession(authOptions)
  return <EmailSettings canEdit={await can(session, "settings", "update")} />
}
