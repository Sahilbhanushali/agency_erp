"use client"

import { useEffect, useRef } from "react"
import { CalendarClock, ChevronLeft, ChevronRight, FolderKanban, LayoutGrid, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn, getMediaUrl } from "@/lib/utils"
import { HEALTH_TONE, toneClasses } from "@/lib/ui/status-tone"

export interface ProjectCard {
  id: string
  name: string
  image: string | null
  isActive: boolean
  endDate: string | null
  daysLeft: number | null
  clientName: string | null
  clientLogo: string | null
  manager: { id: number; name: string; avatar: string | null } | null
  members: { id: number; name: string; avatar: string | null }[]
  memberCount: number
  progress: number | null
  tasks: { total: number; done: number; overdue: number }
  posts: { total: number; published: number; pendingApproval: number; pendingClient: number }
  health: "on_track" | "due_soon" | "attention" | "inactive"
}

export const HEALTH: Record<ProjectCard["health"], { label: string; className: string }> = {
  on_track: { label: "On track", className: toneClasses[HEALTH_TONE.on_track] },
  due_soon: { label: "Due soon", className: toneClasses[HEALTH_TONE.due_soon] },
  attention: { label: "Needs attention", className: toneClasses[HEALTH_TONE.attention] },
  inactive: { label: "Inactive", className: toneClasses[HEALTH_TONE.inactive] },
}

export function deadlineText(p: Pick<ProjectCard, "endDate" | "daysLeft">) {
  if (!p.endDate || p.daysLeft === null) return "No deadline"
  if (p.daysLeft < 0) return `${-p.daysLeft}d past deadline`
  if (p.daysLeft === 0) return "Due today"
  return `${p.daysLeft}d left`
}

function Initials({ name, avatar, className }: { name: string; avatar: string | null; className?: string }) {
  return avatar ? (
    // eslint-disable-next-line @next/next/no-img-element -- uploaded avatar
    <img src={getMediaUrl(avatar)} alt="" loading="lazy" className={cn("size-6 rounded-full object-cover ring-2 ring-card", className)} />
  ) : (
    <span className={cn("grid size-6 place-items-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground ring-2 ring-card", className)}>
      {name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
    </span>
  )
}

export function MemberStack({ members, total }: { members: ProjectCard["members"]; total: number }) {
  if (!total) return <span className="text-xs text-muted-foreground">No team assigned</span>
  return (
    <span className="flex items-center" aria-label={`${total} team member${total === 1 ? "" : "s"}: ${members.map((m) => m.name).join(", ")}`}>
      {members.slice(0, 4).map((m, i) => (
        <span key={m.id} className={i ? "-ml-1.5" : ""} title={m.name}>
          <Initials name={m.name} avatar={m.avatar} />
        </span>
      ))}
      {total > 4 && <span className="-ml-1.5 grid size-6 place-items-center rounded-full bg-muted text-[10px] font-medium ring-2 ring-card">+{total - 4}</span>}
    </span>
  )
}

/**
 * Projects across the top of the dashboard. Picking one filters the whole dashboard; the
 * selection lives in the URL (?project=) so it survives a refresh and can be shared.
 */
export function ProjectCarousel({
  projects,
  selected,
  onSelect,
  totals,
}: {
  projects: ProjectCard[]
  selected: string | null
  onSelect: (id: string | null) => void
  totals: { projects: number; attention: number }
}) {
  const track = useRef<HTMLDivElement>(null)
  const scrollBy = (dir: 1 | -1) => track.current?.scrollBy({ left: dir * Math.max(280, track.current.clientWidth * 0.8), behavior: "smooth" })
  // Keep the selected card in view (e.g. when arriving with ?project= in the URL).
  useEffect(() => {
    const el = track.current?.querySelector<HTMLElement>(`[data-project="${selected ?? "all"}"]`)
    el?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" })
  }, [selected])

  return (
    <section aria-label="Projects" className="relative">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Projects</h2>
        <div className="flex gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Scroll projects left" onClick={() => scrollBy(-1)}><ChevronLeft /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Scroll projects right" onClick={() => scrollBy(1)}><ChevronRight /></Button>
        </div>
      </div>
      <div ref={track} role="listbox" aria-label="Filter the dashboard by project" className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:thin]">
        <button
          type="button"
          role="option"
          aria-selected={!selected}
          data-project="all"
          onClick={() => onSelect(null)}
          className={cn(
            "flex w-44 shrink-0 snap-start flex-col justify-between rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !selected ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border/70 bg-card hover:border-primary/40",
          )}
        >
          <LayoutGrid className="size-5" aria-hidden="true" />
          <span>
            <span className="block text-sm font-semibold">All projects</span>
            <span className={cn("text-xs", !selected ? "text-primary-foreground/80" : "text-muted-foreground")}>
              {totals.projects} project{totals.projects === 1 ? "" : "s"}
              {totals.attention ? ` · ${totals.attention} need attention` : ""}
            </span>
          </span>
        </button>
        {projects.map((p) => {
          const on = selected === p.id
          const h = HEALTH[p.health]
          return (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={on}
              data-project={p.id}
              onClick={() => onSelect(on ? null : p.id)}
              className={cn(
                "group flex w-72 shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-card text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "border-primary ring-2 ring-primary/30 shadow-md" : "border-border/70 hover:border-primary/40 hover:shadow-sm",
              )}
            >
              <span className="relative block h-24 w-full overflow-hidden bg-gradient-to-br from-primary/15 via-primary/5 to-muted">
                {p.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- uploaded project cover
                  <img src={getMediaUrl(p.image)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                ) : (
                  <span className="grid h-full place-items-center">
                    {p.clientLogo ? (
                      // eslint-disable-next-line @next/next/no-img-element -- client logo
                      <img src={getMediaUrl(p.clientLogo)} alt="" loading="lazy" className="size-12 rounded-lg object-contain" />
                    ) : (
                      <FolderKanban className="size-8 text-primary/50" aria-hidden="true" />
                    )}
                  </span>
                )}
                <span className="absolute left-2 top-2 rounded-full bg-card/95 shadow-sm"><span className={cn("block rounded-full border px-2 py-0.5 text-[11px] font-medium", h.className)}>{h.label}</span></span>
              </span>
              <span className="flex flex-1 flex-col gap-2 p-3">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground" title={p.name}>{p.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{p.clientName ?? "No client"}</span>
                </span>
                <span className="block">
                  <span className="mb-1 flex justify-between text-xs">
                    <span className="text-muted-foreground">Progress</span>
                    <span className="font-medium tabular-nums text-foreground">{p.progress === null ? "No work yet" : `${p.progress}%`}</span>
                  </span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${p.progress ?? 0}%` }} />
                  </span>
                </span>
                <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className={cn("inline-flex items-center gap-1", p.daysLeft !== null && p.daysLeft < 0 && p.isActive && "text-destructive")}>
                    <CalendarClock className="size-3.5" aria-hidden="true" />
                    {deadlineText(p)}
                  </span>
                  <MemberStack members={p.members} total={p.memberCount} />
                </span>
                <span className="flex flex-wrap gap-1.5 text-[11px]">
                  {p.tasks.overdue > 0 && <span className={cn("rounded border px-1.5 py-0.5 font-medium", toneClasses.danger)}>{p.tasks.overdue} overdue</span>}
                  {p.posts.pendingApproval > 0 && <span className={cn("rounded border px-1.5 py-0.5 font-medium", toneClasses.warning)}>{p.posts.pendingApproval} to approve</span>}
                  {p.posts.pendingClient > 0 && <span className={cn("rounded border px-1.5 py-0.5 font-medium", toneClasses.warning)}>{p.posts.pendingClient} with client</span>}
                  <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                    <Users className="size-3" aria-hidden="true" />
                    {p.tasks.done}/{p.tasks.total} tasks · {p.posts.published}/{p.posts.total} posts live
                  </span>
                </span>
              </span>
            </button>
          )
        })}
        {projects.length === 0 && (
          <div className="flex h-40 w-full items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
            You aren’t on any projects yet. Projects you manage or are assigned to appear here.
          </div>
        )}
      </div>
    </section>
  )
}
