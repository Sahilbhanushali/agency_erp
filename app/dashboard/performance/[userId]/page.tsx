import type { Metadata } from "next"
import EmployeeReport from "@/components/reports/employee-report"

export const metadata: Metadata = { title: "Employee performance" }

export default async function EmployeePerformancePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params
  return <EmployeeReport userId={Number(userId)} />
}
