/**
 * Google Drive / Docs links → something we can preview.
 *
 * Pure and dependency-free (unit-tested in lib/drive-link.test.mjs). The old helper only
 * understood `drive.google.com/file/d/<id>`, so `open?id=`, `uc?id=`, Docs/Slides/Sheets
 * links and folders all rendered as a bare link icon — or, on the client share page, as
 * a broken <img>.
 *
 * Previews only load for files shared as "Anyone with the link". For private files
 * Google shows its own sign-in/request-access page instead; the UI says so and always
 * offers "Open in Drive".
 */

export type DriveKind = "file" | "document" | "presentation" | "spreadsheet" | "drawing" | "form" | "folder"

export interface DriveLink {
  kind: DriveKind
  id: string
  /** Embeddable URL for an <iframe>. */
  previewUrl: string
  /** Image thumbnail (files and Docs), or null when Google has none (folders, forms). */
  thumbnailUrl: string | null
  /** The original link, for "Open in Drive". */
  openUrl: string
}

const ID = "[-\\w]{10,}"

const DOCS_KINDS: Record<string, DriveKind> = {
  document: "document",
  presentation: "presentation",
  spreadsheets: "spreadsheet",
  drawings: "drawing",
  forms: "form",
}

export function parseDriveLink(raw: string | null | undefined): DriveLink | null {
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  if (!/(^|\.)(drive|docs)\.google\.com$|^drive\.usercontent\.google\.com$/.test(host)) return null

  // Files shared with a resource key need it on every derived URL, or they 404.
  const resourceKey = url.searchParams.get("resourcekey")
  const withKey = (u: string) => (resourceKey ? `${u}${u.includes("?") ? "&" : "?"}resourcekey=${encodeURIComponent(resourceKey)}` : u)
  const thumb = (id: string) => withKey(`https://drive.google.com/thumbnail?id=${id}&sz=w1000`)
  const path = url.pathname

  // docs.google.com/{document|presentation|spreadsheets|drawings|forms}/d/<id>/...
  const docs = path.match(new RegExp(`^/(document|presentation|spreadsheets|drawings|forms)/(?:u/\\d+/)?d/(e/)?(${ID})`))
  if (host.startsWith("docs.") && docs) {
    const kind = DOCS_KINDS[docs[1]]
    const published = !!docs[2] // /d/e/<id>: a "publish to web" link
    const id = docs[3]
    const base = `https://docs.google.com/${docs[1]}/d/${published ? "e/" : ""}${id}`
    const previewUrl =
      kind === "form"
        ? `${base}/viewform?embedded=true`
        : published
          ? `${base}/${kind === "presentation" ? "embed" : "pubhtml"}`
          : withKey(`${base}/preview`)
    return { kind, id, previewUrl, thumbnailUrl: kind === "form" || published ? null : thumb(id), openUrl: raw }
  }

  // drive.google.com/drive/(u/0/)folders/<id>
  const folder = path.match(new RegExp(`/folders/(${ID})`))
  if (folder) {
    const id = folder[1]
    return {
      kind: "folder",
      id,
      previewUrl: withKey(`https://drive.google.com/embeddedfolderview?id=${id}#grid`),
      thumbnailUrl: null,
      openUrl: raw,
    }
  }

  // drive.google.com/file/d/<id>/..., or ?id=<id> on /open, /uc, /thumbnail, usercontent /download
  const id =
    path.match(new RegExp(`/file/(?:u/\\d+/)?d/(${ID})`))?.[1] ??
    (new RegExp(`^${ID}$`).test(url.searchParams.get("id") ?? "") ? url.searchParams.get("id") : null)
  if (!id) return null
  return {
    kind: "file",
    id,
    previewUrl: withKey(`https://drive.google.com/file/d/${id}/preview`),
    thumbnailUrl: thumb(id),
    openUrl: raw,
  }
}

export const DRIVE_KIND_LABELS: Record<DriveKind, string> = {
  file: "Google Drive file",
  document: "Google Doc",
  presentation: "Google Slides",
  spreadsheet: "Google Sheet",
  drawing: "Google Drawing",
  form: "Google Form",
  folder: "Google Drive folder",
}
