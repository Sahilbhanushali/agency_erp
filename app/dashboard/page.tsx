import type { Metadata } from "next"
import { Suspense } from "react"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import DashboardHome from "@/components/dashboard/dashboard-home"

export const metadata: Metadata = { title: "Dashboard" }

/**
 * The home page. What it shows is decided server-side per request by
 * /api/dashboard/overview (lib/dashboard/overview.ts): the caller's scope (own work,
 * their projects, or the whole company) and the project picked in the carousel.
 */
export default async function DashboardPage() {
  const session = await getServerSession(authOptions)
  return (
    <Suspense>
      <DashboardHome userName={session?.user?.name ?? "there"} />
    </Suspense>
  )
}
