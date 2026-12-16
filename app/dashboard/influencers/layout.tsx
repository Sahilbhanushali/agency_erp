import type { ReactNode } from "react"
import { guardPage } from "@/lib/permissions/guard"

/** Server-side read guard for the directory and every influencer page. APIs check separately. */
export default async function Layout({ children }: { children: ReactNode }) {
  const gate = await guardPage("influencers", "read", "influencers")
  if (!gate.ok) return gate.response
  return <>{children}</>
}
