"use client"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { cn, getMediaUrl } from "@/lib/utils"

/**
 * A client's logo (or photo), with their initials when there is no image or it fails to
 * load. The URL goes through getMediaUrl like every other uploaded file, so it resolves
 * on any host; the old code put the raw value — sometimes the string "No Avatar" —
 * straight into <img src> and showed a broken image.
 */
export function ClientLogo({
  src,
  name,
  className,
}: {
  src?: string | null
  name?: string | null
  className?: string
}) {
  const initials =
    (name ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase())
      .join("") || "?"
  const url = src ? getMediaUrl(src) : ""
  return (
    <Avatar className={cn("size-8 shrink-0 border border-border/60", className)}>
      {url && <AvatarImage src={url} alt={name ? `${name} logo` : "Client logo"} className="object-cover" />}
      <AvatarFallback className="bg-muted text-xs font-semibold text-muted-foreground">{initials}</AvatarFallback>
    </Avatar>
  )
}
