import type { ReactNode } from "react"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can } from "@/lib/api-auth"
import NoAccess from "@/components/finance/no-access"

/**
 * Team performance reports: company-wide with reports:read, one's own with
 * reports:read_own. The API enforces the same rule on every request.
 */
export default async function Layout({ children }: { children: ReactNode }) {
  const session = await getServerSession(authOptions)
  const [all, own] = await Promise.all([can(session, "reports", "read"), can(session, "reports", "read_own")])
  if (!all && !own) return <NoAccess what="performance reports" />
  return <>{children}</>
}
