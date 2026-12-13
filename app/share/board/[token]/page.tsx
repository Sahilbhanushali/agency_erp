import type { Metadata } from "next"
import { PublicBoardViewer } from "@/components/canvas/public-board-viewer"
import { publicBoard, resolveShareToken } from "@/lib/canvas/share-links"

export const dynamic = "force-dynamic"

// The URL holds a credential: keep it out of search engines and out of Referer headers
// sent to the external images and links a board may contain.
export const metadata: Metadata = { title: "Shared board", robots: { index: false, follow: false }, referrer: "no-referrer" }

export default async function SharedBoardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const link = await resolveShareToken(token, { countView: true })
  const board = link ? await publicBoard(link.canvasId) : null

  if (!board) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-6">
        <div role="alert" className="max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">This link no longer works</h1>
          <p className="mt-2 text-sm text-slate-600">It may have expired or been switched off. Ask the person who sent it for a new link.</p>
        </div>
      </main>
    )
  }

  return <PublicBoardViewer token={token} board={board} />
}
