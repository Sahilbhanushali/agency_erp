import type { Metadata } from "next"
import { InfluencerDetail } from "@/components/influencers/influencer-detail"

export const metadata: Metadata = { title: "Influencer" }

export default async function InfluencerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <InfluencerDetail id={id} />
}
