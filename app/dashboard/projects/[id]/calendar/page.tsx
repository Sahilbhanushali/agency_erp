import type { Metadata } from "next"
import { ContentCalendar } from "@/components/content-calendar/content-calendar"

export const metadata: Metadata = { title: "Content calendar" }

/** A project's pre-planned content calendar: month grid, plan table, ideas, sources, rules, mix check. */
export default async function ContentCalendarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <ContentCalendar projectId={id} />
}
