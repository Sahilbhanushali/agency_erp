import type { Metadata } from "next"
import { InfluencerDirectory } from "@/components/influencers/influencer-directory"

export const metadata: Metadata = { title: "Influencers" }

export default function InfluencersPage() {
  return <InfluencerDirectory />
}
