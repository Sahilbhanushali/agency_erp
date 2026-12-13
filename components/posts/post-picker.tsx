"use client"

import { useEffect, useState } from "react"
import useSWR from "swr"
import { Check, ChevronsUpDown, Link2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Badge } from "@/components/ui/badge"
import { badgeVariant, STAGE_TONE } from "@/lib/ui/status-tone"
import { cn } from "@/lib/utils"

export interface PostOption {
  id: string
  title: string
  type: string
  stage: string
  stageLabel: string
  project: { id: string; name: string }
  client: string | null
}

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load posts")
  return body as { posts: PostOption[] }
}

/**
 * Pick the post a task or to-do is for. Searches the posts the caller can see and shows
 * enough to recognise one — client, project and stage — not just a title. Optional:
 * "No related post" clears it.
 */
export function PostPicker({
  id,
  value,
  onChange,
  projectId,
  disabled,
}: {
  id?: string
  value: string | null
  onChange: (postId: string | null, post: PostOption | null) => void
  /** Limit choices to one project (e.g. when the task is already on a project). */
  projectId?: string | null
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  useEffect(() => {
    const t = setTimeout(() => setQ(search), 250)
    return () => clearTimeout(t)
  }, [search])
  const params = new URLSearchParams()
  if (q) params.set("search", q)
  if (projectId) params.set("projectId", projectId)
  const { data, isLoading, error } = useSWR(open ? `/api/posts/options?${params}` : null, fetcher, { keepPreviousData: true })
  // The linked post's details, so the trigger can name it before the list is opened.
  const { data: selectedData } = useSWR(value ? `/api/posts/options?ids=${value}` : null, fetcher)
  const selected = selectedData?.posts.find((p) => p.id === value) ?? data?.posts.find((p) => p.id === value) ?? null

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" disabled={disabled} className="h-auto min-h-9 w-full justify-between gap-2 py-1.5 text-left font-normal" aria-label={selected ? `Related post: ${selected.title}` : "Choose a related post"}>
          {selected ? (
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 truncate text-sm"><Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />{selected.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{[selected.client, selected.project.name, selected.stageLabel].filter(Boolean).join(" · ")}</span>
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">{value ? "Loading…" : "No related post"}</span>
          )}
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(28rem,calc(100vw-2rem))] p-2" align="start">
        <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts by title or project" aria-label="Search posts" className="mb-2 h-9" />
        <div className="max-h-72 overflow-y-auto" role="listbox" aria-label="Posts">
          {value && (
            <button type="button" onClick={() => (onChange(null, null), setOpen(false))} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm text-muted-foreground hover:bg-muted">
              <X className="size-4" aria-hidden="true" /> No related post
            </button>
          )}
          {error ? (
            <p className="px-2 py-3 text-xs text-destructive">{(error as Error).message}</p>
          ) : !data && isLoading ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">Loading posts…</p>
          ) : data?.posts.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">{q ? "No posts match." : "No posts you can link to."}</p>
          ) : (
            data?.posts.map((p) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={p.id === value}
                onClick={() => (onChange(p.id, p), setOpen(false))}
                className={cn("flex w-full items-start gap-2 rounded px-2 py-2 text-left hover:bg-muted", p.id === value && "bg-muted")}
              >
                <Check className={cn("mt-0.5 size-4 shrink-0", p.id === value ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{p.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[p.client, p.project.name].filter(Boolean).join(" · ")}</span>
                </span>
                <Badge variant={badgeVariant(STAGE_TONE[p.stage] ?? "neutral")} className="shrink-0">{p.stageLabel}</Badge>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
