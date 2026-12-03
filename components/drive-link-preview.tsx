"use client"

import { useState } from "react"
import {
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Folder,
  HardDrive,
  ListChecks,
  PenTool,
  Presentation,
  Eye,
  type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { DRIVE_KIND_LABELS, parseDriveLink, type DriveKind, type DriveLink } from "@/lib/drive-link"

const KIND_ICON: Record<DriveKind, LucideIcon> = {
  file: HardDrive,
  document: FileText,
  presentation: Presentation,
  spreadsheet: FileSpreadsheet,
  drawing: PenTool,
  form: ListChecks,
  folder: Folder,
}

const ACCESS_HINT =
  "If Google asks you to sign in or request access, the file isn't shared as “Anyone with the link”."

/** True when this URL is a Google Drive/Docs link we can preview. */
export const isDriveLink = (url: string | null | undefined) => parseDriveLink(url) !== null

/** Icon + label card shown when there is no thumbnail (folders, forms, private files). */
function DriveFallback({ drive, title, compact }: { drive: DriveLink; title?: string | null; compact?: boolean }) {
  const Icon = KIND_ICON[drive.kind]
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-sky-500/10 to-emerald-500/5 p-3 text-center">
      <Icon className={cn("text-sky-600 dark:text-sky-400", compact ? "size-5" : "size-9")} aria-hidden="true" />
      {!compact && (
        <>
          <span className="line-clamp-2 text-xs font-medium text-foreground">{title || DRIVE_KIND_LABELS[drive.kind]}</span>
          <span className="text-xs text-muted-foreground">{DRIVE_KIND_LABELS[drive.kind]}</span>
        </>
      )}
    </div>
  )
}

/** Full-size preview of a Drive link in a dialog, with "Open in Drive". */
export function DrivePreviewDialog({
  url,
  title,
  open,
  onOpenChange,
}: {
  url: string
  title?: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const drive = parseDriveLink(url)
  if (!drive) return null
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[90vh] max-w-[min(1100px,95vw)] flex-col gap-3 p-4 sm:max-w-[min(1100px,95vw)]">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-base">{title || DRIVE_KIND_LABELS[drive.kind]}</DialogTitle>
          <DialogDescription className="text-xs">{ACCESS_HINT}</DialogDescription>
        </DialogHeader>
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-muted">
          {open && (
            <iframe
              src={drive.previewUrl}
              title={`Preview: ${title || DRIVE_KIND_LABELS[drive.kind]}`}
              className="absolute inset-0 h-full w-full border-0"
              allow="autoplay; encrypted-media; fullscreen"
              allowFullScreen
            />
          )}
        </div>
        <DialogFooter>
          <Button asChild variant="outline" size="sm">
            <a href={drive.openUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" /> Open in Google Drive
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * A Drive link as a tile: the file's real thumbnail (from Google), falling back to an
 * icon card when Google has none or the file is private. Clicking opens the full preview.
 */
export function DriveThumbnail({
  url,
  title,
  className,
  compact = false,
}: {
  url: string
  title?: string | null
  className?: string
  /** Small tiles (e.g. 56px strips): icon only, no labels or overlay. */
  compact?: boolean
}) {
  const drive = parseDriveLink(url)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  if (!drive) return null
  const label = title || DRIVE_KIND_LABELS[drive.kind]
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
        }}
        aria-label={`Preview ${label}`}
        title={label}
        className={cn(
          "group relative block h-full w-full overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        {/* The icon card is always underneath, so the tile is never blank while Google
            answers (or when it refuses: private files get an error page, not an image). */}
        <DriveFallback drive={drive} title={title} compact={compact} />
        {drive.thumbnailUrl && !failed && (
          // eslint-disable-next-line @next/next/no-img-element -- third-party, size unknown
          <img
            src={drive.thumbnailUrl}
            alt={label}
            referrerPolicy="no-referrer"
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={cn(
              "absolute inset-0 h-full w-full object-cover transition-opacity duration-300",
              loaded ? "opacity-100" : "opacity-0",
            )}
          />
        )}
        {!compact && (
          <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-6 text-left text-xs font-medium text-white">
            <HardDrive className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{DRIVE_KIND_LABELS[drive.kind]}</span>
            <Eye className="ml-auto size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
          </span>
        )}
      </button>
      <DrivePreviewDialog url={url} title={title} open={open} onOpenChange={setOpen} />
    </>
  )
}

/** A Drive link previewed inline (for views that already show one asset large). */
export function DriveEmbed({ url, title, className }: { url: string; title?: string | null; className?: string }) {
  const drive = parseDriveLink(url)
  if (!drive) return null
  const label = title || DRIVE_KIND_LABELS[drive.kind]
  return (
    <div className={cn("flex h-full w-full flex-col overflow-hidden rounded border border-border", className)}>
      <div className="relative min-h-0 flex-1 bg-muted">
        <iframe
          src={drive.previewUrl}
          title={`Preview: ${label}`}
          loading="lazy"
          className="absolute inset-0 h-full w-full border-0"
          allow="autoplay; encrypted-media; fullscreen"
          allowFullScreen
        />
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-border bg-muted/50 p-2">
        <HardDrive className="size-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-xs text-foreground" title={label}>
          {label}
        </span>
        <a
          href={drive.openUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Open <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      </div>
    </div>
  )
}
