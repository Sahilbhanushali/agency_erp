"use client"

import { useState, type ReactNode } from "react"
import { ExternalLink, HardDrive, Pin } from "lucide-react"
import { parseDriveLink } from "@/lib/drive-link"
import { cn } from "@/lib/utils"

/**
 * A Drive photo on an approval card, drawn as our own image so a click opens the proofing
 * view (pins + correction comments). Google's embedded preview handles clicks itself and
 * sends people to Google Drive, which is what made pinning on Drive deliverables impossible.
 *
 * If Google won't serve the picture (the file isn't shared "Anyone with the link"), the
 * `fallback` (the usual Drive preview) is shown instead.
 */
export function DriveProofThumbnail({
  url,
  src,
  title,
  onOpen,
  fallback,
  className,
}: {
  url: string
  /** Picture to show: from pinnableImageUrl(). */
  src: string
  title?: string | null
  onOpen: () => void
  fallback: ReactNode
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const drive = parseDriveLink(url)
  const label = title && title !== "drive.google.com" ? title : "Google Drive photo"
  if (!drive) return <>{fallback}</>
  if (failed) {
    // Google wouldn't give us the picture (usually: not shared "Anyone with the link").
    // Keep its preview visible, but a click on the card still opens the review dialog —
    // never Google Drive — where the reason and the "Open in Drive" link are shown.
    return (
      <div className={cn("relative h-full w-full", className)}>
        {fallback}
        <button
          type="button"
          onClick={onOpen}
          className="absolute inset-0 bottom-10 z-10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          aria-label={`Review ${label}`}
          title="Open the review. Pins need the Drive file shared as “Anyone with the link”."
        />
      </div>
    )
  }
  return (
    <div className={cn("relative h-full w-full", className)}>
      <button
        type="button"
        onClick={onOpen}
        className="group/drive block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        aria-label={`Review ${label}: add pins and correction comments`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- remote Drive thumbnail */}
        <img
          src={src}
          alt={label}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-6 text-xs font-medium text-white opacity-0 transition-opacity group-hover/drive:opacity-100 group-focus-visible/drive:opacity-100">
          <Pin className="size-3.5" aria-hidden="true" /> Click to review &amp; pin corrections
        </span>
      </button>
      <a
        href={drive.openUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="absolute right-2 top-2 inline-flex min-h-8 items-center gap-1 rounded-md bg-background/90 px-2 text-xs font-medium text-foreground shadow-sm hover:bg-background"
        aria-label={`Open ${label} in Google Drive`}
      >
        <HardDrive className="size-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
        Drive <ExternalLink className="size-3" aria-hidden="true" />
      </a>
    </div>
  )
}
