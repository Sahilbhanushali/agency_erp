import { parseDriveLink } from "@/lib/drive-link"
import { isPresentationUrl } from "@/lib/posts/content-types"

/**
 * What a post asset IS, so each viewer renders it the right way. The proofing canvas
 * used to put every asset into an <img>, so Drive links, videos, PDFs and decks all
 * showed as a broken image.
 */
export type AssetKind = "image" | "video" | "drive" | "pdf" | "presentation" | "link"

const VIDEO_EXT = /\.(mp4|mov|webm|m4v|avi|mkv)$/i
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|svg|bmp|heic)$/i

export function assetKind(asset: { url?: string | null; filename?: string | null; type?: string | null }): AssetKind {
  const url = asset.url ?? ""
  const name = (asset.filename ?? "").toLowerCase()
  const type = (asset.type ?? "").toLowerCase()
  const path = url.split(/[?#]/)[0].toLowerCase()

  if (parseDriveLink(url)) return "drive"
  if (type.includes("presentation") || type === "application/vnd.ms-powerpoint" || isPresentationUrl(name) || isPresentationUrl(path)) {
    return "presentation"
  }
  if (type === "application/pdf" || name.endsWith(".pdf") || path.endsWith(".pdf")) return "pdf"
  if (type.startsWith("video/") || VIDEO_EXT.test(name) || VIDEO_EXT.test(path)) return "video"
  if (type.startsWith("image/") || IMAGE_EXT.test(name) || IMAGE_EXT.test(path)) return "image"
  if (type === "link") return "link"
  // Uploaded files without a recognisable type are almost always images in this app.
  return "image"
}

/**
 * A picture of the asset that feedback pins can be placed on, or null when there is none.
 * Uploaded images are used as they are. A Drive *file* (usually a photo) is shown through
 * Google's full-size thumbnail, so reviewers can pin corrections on Drive deliverables too —
 * pins are stored as percentages, so any faithful rendering of the picture works. Docs,
 * Slides, folders etc. have no single picture to pin on and use the live preview instead.
 */
export function pinnableImageUrl(asset: { url?: string | null; filename?: string | null; type?: string | null }): string | null {
  const kind = assetKind(asset)
  if (kind === "image") return asset.url ?? null
  if (kind !== "drive") return null
  const drive = parseDriveLink(asset.url)
  if (!drive || (drive.kind !== "file" && drive.kind !== "drawing") || !drive.thumbnailUrl) return null
  return drive.thumbnailUrl.replace("sz=w1000", "sz=w2000")
}
