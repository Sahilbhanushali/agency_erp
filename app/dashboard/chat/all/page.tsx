import type { Metadata } from "next"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can } from "@/lib/api-auth"
import { OversightView } from "@/components/chat/oversight-view"

export const metadata: Metadata = { title: "All chats" }

/**
 * Chat oversight. The page checks chat_oversight:read so anyone else sees an explanation;
 * every API route it calls checks it again.
 */
export default async function AllChatsPage() {
  const session = await getServerSession(authOptions)
  if (!(await can(session, "chat_oversight", "read"))) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-border bg-card p-8 text-center">
        <h1 className="text-lg font-semibold">You can't view other people's chats</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Reading every conversation is limited to administrators (<strong>Chat Oversight</strong> in Roles &amp; Permissions).
        </p>
      </div>
    )
  }
  return <OversightView />
}
