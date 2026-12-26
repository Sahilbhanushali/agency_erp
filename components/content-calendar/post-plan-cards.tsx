"use client"

import Link from "next/link"
import useSWR from "swr"
import toast from "react-hot-toast"
import { CalendarDays, ListChecks } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { unresolvedBrackets } from "@/lib/content-calendar/schema"
import { api, fetcher } from "./api"

/** The content-calendar plan of a post (hook, visual direction, outline), on the post page. */
export function PostPlanCard({
  post,
}: {
  post: { id: string; title: string; hook?: string | null; visualDirection?: string | null; contentOutline?: string | null; scheduledAt?: string | null; project: { id: string } }
}) {
  if (!post.hook && !post.visualDirection && !post.contentOutline) return null
  const brackets = unresolvedBrackets(post.title, post.hook, post.contentOutline)
  const month = post.scheduledAt ? new Date(post.scheduledAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7) : null
  return (
    <Card className="border border-border shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between border-b border-border bg-muted/30 px-4 py-2.5">
        <CardTitle className="text-sm font-semibold">Plan</CardTitle>
        <Link href={`/dashboard/projects/${post.project.id}/calendar?tab=plan${month ? `&month=${month}` : ""}`} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <CalendarDays className="size-3.5" aria-hidden="true" /> Content calendar
        </Link>
      </CardHeader>
      <CardContent className="space-y-3 p-4 text-sm">
        {post.hook && (
          <div>
            <p className="text-xs font-medium text-muted-foreground">Hook</p>
            <p className="whitespace-pre-wrap">{post.hook}</p>
          </div>
        )}
        {post.visualDirection && (
          <div>
            <p className="text-xs font-medium text-muted-foreground">Visual direction</p>
            <p className="whitespace-pre-wrap">{post.visualDirection}</p>
          </div>
        )}
        {post.contentOutline && (
          <div>
            <p className="text-xs font-medium text-muted-foreground">Slide / content outline</p>
            <ol className="mt-1 space-y-0.5">
              {post.contentOutline.split(/\s*\|\s*|\n/).filter(Boolean).map((line, i) => <li key={i} className="text-sm">{line}</li>)}
            </ol>
          </div>
        )}
        {brackets.length > 0 && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-900 dark:text-amber-200">Still to verify: {brackets.join(", ")}</p>
        )}
      </CardContent>
    </Card>
  )
}

interface Checklist {
  version: number
  canTick: boolean
  rules: { id: string; title: string; detail: string | null; checked: boolean; checkedAt: string | null; checkedBy: { id: number; name: string | null } | null }[]
}

/**
 * The project's content rules as a checklist on this post. Approval is refused until
 * every rule is ticked for the post's current version — an edit clears the ticks.
 */
export function PostRuleChecklist({ postId, version }: { postId: string; version: number }) {
  const key = `/api/posts/${postId}/rule-checks`
  const { data, error, mutate } = useSWR<Checklist>(`${key}?v=${version}`, () => fetcher<Checklist>(key))
  if (error || !data || data.rules.length === 0) return null

  const done = data.rules.filter((r) => r.checked).length
  const all = done === data.rules.length
  const tick = async (ruleId: string, checked: boolean) => {
    try {
      const next = await api<Checklist>(key, { method: "PUT", json: { ruleId, checked } })
      await mutate(next, { revalidate: false })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the checklist")
    }
  }

  return (
    <Card className="border border-border shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between border-b border-border bg-muted/30 px-4 py-2.5">
        <CardTitle className="flex items-center gap-1.5 text-sm font-semibold"><ListChecks className="size-4" aria-hidden="true" /> Rules &amp; gates</CardTitle>
        <span className={all ? "text-xs font-medium text-emerald-700 dark:text-emerald-400" : "text-xs text-muted-foreground"}>{done}/{data.rules.length}{all ? " · ready to approve" : ""}</span>
      </CardHeader>
      <CardContent className="space-y-1 p-3">
        {!data.canTick && !all && <p className="px-1 pb-1 text-xs text-muted-foreground">A reviewer ticks these before approving.</p>}
        <ul className="space-y-1">
          {data.rules.map((r) => (
            <li key={r.id}>
              <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-md p-1.5 hover:bg-muted/50 has-[:disabled]:cursor-default">
                <Checkbox checked={r.checked} disabled={!data.canTick} onCheckedChange={(v) => void tick(r.id, v === true)} className="mt-0.5" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{r.title}</span>
                  {r.detail && <span className="block text-xs text-muted-foreground">{r.detail}</span>}
                  {r.checked && r.checkedBy?.name && <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">Checked by {r.checkedBy.name}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {data.canTick && !all && (
          <p className="px-1 pt-1 text-[11px] text-muted-foreground">Approval unlocks when every rule is ticked. Editing the post clears the ticks.</p>
        )}
      </CardContent>
    </Card>
  )
}
