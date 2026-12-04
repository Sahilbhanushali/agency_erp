import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { can } from "@/lib/api-auth"
import PerformanceDashboard from "@/components/reports/performance-dashboard"

export const metadata: Metadata = { title: "Team performance" }

export default async function PerformancePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const session = await getServerSession(authOptions)
  // Own-report-only access goes straight to that person's report.
  if (!(await can(session, "reports", "read"))) {
    const qs = new URLSearchParams(await searchParams).toString()
    redirect(`/dashboard/performance/${session?.user?.id}${qs ? `?${qs}` : ""}`)
  }
  return <PerformanceDashboard />
}
