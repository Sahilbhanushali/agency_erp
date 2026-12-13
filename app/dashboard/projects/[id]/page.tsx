import type { Metadata } from "next"
import { Suspense } from "react"
import ProjectDetail from "@/components/projects/project-detail"

export const metadata: Metadata = { title: "Project" }

/** Project overview with Tasks, Posts, Team, Activity and Files tabs (?tab=). */
export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <Suspense>
      <ProjectDetail id={id} />
    </Suspense>
  )
}
