"use client"

import { useEffect, useState } from "react"
import { ExternalLink, ImageOff, Link as LinkIcon } from "lucide-react"
import { DriveEmbed } from "@/components/drive-link-preview"
import { PresentationFileCard } from "@/components/posts/presentation-file-card"
import { assetKind, type AssetKind } from "@/lib/posts/asset-kind"
import { cn, getMediaUrl } from "@/lib/utils"

export interface ViewableAsset {
  url: string
  filename?: string | null
  /** Stored type: a MIME type, "link", or empty. */
  type?: string | null
}

const displayName = (filename?: string | null) => (filename && filename !== "drive.google.com" ? filename : null)

/**
 * Shows any post asset with the viewer it needs: images, videos, Google Drive/Docs
 * links, PDFs, presentations and other links. Every URL goes through getMediaUrl, so
 * uploads resolve via /api/uploads in production. Several screens used to push every
 * asset into an <img> (or a raw path), so anything but an uploaded image was broken.
 */
export function AssetViewer({
  asset,
  className,
  heightClass = "h-[70vh] max-h-[640px]",
}: {
  asset: ViewableAsset
  className?: string
  /** Height for iframe-based viewers (Drive, PDF). */
  heightClass?: string
}) {
  const kind = assetKind(asset)
  return (
    <div className={cn("flex w-full items-center justify-center", className)}>
      <AssetByKind kind={kind} asset={asset} heightClass={heightClass} />
    </div>
  )
}

function AssetByKind({ kind, asset, heightClass }: { kind: AssetKind; asset: ViewableAsset; heightClass: string }) {
  const label = displayName(asset.filename)
  const src = getMediaUrl(asset.url)
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [asset.url])

  if (kind === "drive") {
    return <DriveEmbed url={asset.url} title={label} className={cn("w-full rounded-xl", heightClass)} />
  }
  if (kind === "pdf") {
    return (
      <iframe
        src={src}
        title={label ? `PDF: ${label}` : "PDF"}
        className={cn("w-full rounded-xl border border-border bg-white", heightClass)}
      />
    )
  }
  if (kind === "presentation") {
    return (
      <div className="h-[360px] w-full overflow-hidden rounded-xl border border-border">
        <PresentationFileCard asset={{ url: asset.url, filename: asset.filename }} />
      </div>
    )
  }
  if (kind === "link") {
    return (
      <a
        href={asset.url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-[300px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/30 p-6 text-center hover:bg-muted/50"
      >
        <LinkIcon className="size-8 text-primary" aria-hidden="true" />
        <span className="line-clamp-2 break-all text-sm font-medium text-foreground">{label || asset.url}</span>
        <span className="inline-flex items-center gap-1 text-xs text-primary">
          Open link <ExternalLink className="size-3" aria-hidden="true" />
        </span>
      </a>
    )
  }
  if (failed) {
    return (
      <div role="alert" className="flex h-[300px] w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 p-6 text-center">
        <ImageOff className="size-8 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">This file could not be displayed</p>
        <p className="max-w-sm text-xs text-muted-foreground">It may have been moved or deleted. Open it directly to check.</p>
        <a href={src} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          Open file <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      </div>
    )
  }
  if (kind === "video") {
    return (
      <video
        key={src}
        src={src}
        controls
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        className="max-h-[70vh] w-full rounded-xl bg-black"
      />
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- user uploads of unknown size
    <img
      key={src}
      src={src}
      alt={label || "Post asset"}
      onError={() => setFailed(true)}
      className="max-h-[70vh] w-auto max-w-full rounded-xl object-contain"
    />
  )
}
