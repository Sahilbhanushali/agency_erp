"use client"

import { useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import toast from "react-hot-toast"
import { Loader2, Mail } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"

interface Person { id: number; name: string | null; email?: string; isActive: boolean }
interface Settings {
  manager: Person | null
  teamLead: Person | null
  teamLeadReport: boolean | null
  teamLeadsByDefault: boolean
  onlyChosenRecipients: boolean
  leadGetsReport: boolean
  candidates: { id: number; name: string | null; email: string }[]
  canEdit: boolean
}

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load")
  return body
}

const SELECT =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"

/**
 * Who gets this project's daily status report. Team members never do; the manager always
 * does; the team lead does when this project — or the default for all projects — says so.
 */
export function ProjectReportSettings({ projectId, onChanged }: { projectId: string; onChanged?: () => void }) {
  const key = `/api/projects/${projectId}/report-settings`
  const { data, error, mutate } = useSWR<Settings>(key, fetcher)
  const [saving, setSaving] = useState(false)

  const save = async (patch: { teamLeadId?: number | null; teamLeadReport?: boolean | null }) => {
    setSaving(true)
    try {
      const res = await fetch(key, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? "Could not save")
      await mutate(body, { revalidate: false })
      onChanged?.()
      toast.success("Report recipients updated")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
    } finally {
      setSaving(false)
    }
  }

  const header = (
    <CardHeader className="pb-3">
      <CardTitle className="flex items-center gap-2 text-sm"><Mail className="size-4" aria-hidden="true" /> Status report email</CardTitle>
      <CardDescription className="text-xs">The daily project status report. Team members are not sent it.</CardDescription>
    </CardHeader>
  )
  if (error) {
    return (
      <Card>
        {header}
        <CardContent className="text-sm">
          <p>{error.message}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => mutate()}>Try again</Button>
        </CardContent>
      </Card>
    )
  }
  if (!data) {
    return (
      <Card>
        {header}
        <CardContent className="space-y-2"><Skeleton className="h-5 w-2/3" /><Skeleton className="h-10 w-full" /></CardContent>
      </Card>
    )
  }

  const choice = data.teamLeadReport === null ? "default" : data.teamLeadReport ? "on" : "off"
  const name = (p: Person | null) => p?.name ?? "—"

  return (
    <Card>
      {header}
      <CardContent className="space-y-4 text-sm">
        {data.onlyChosenRecipients && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200" role="note">
            The report is set to go only to the people chosen in Settings → Scheduled jobs, so the manager and team lead below are not sent it right now.
          </p>
        )}

        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Manager</dt>
            <dd className="font-medium">
              {data.manager ? (
                <>
                  {name(data.manager)} {data.manager.isActive ? <span className="text-xs font-normal text-emerald-700 dark:text-emerald-400">· gets it</span> : <span className="text-xs font-normal text-muted-foreground">· deactivated, not sent</span>}
                </>
              ) : (
                <span className="font-normal text-muted-foreground">No manager set{data.canEdit ? " — set one with Manage team" : ""}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Team lead</dt>
            <dd className="font-medium">
              {data.teamLead ? (
                <>
                  {name(data.teamLead)}{" "}
                  <span className={data.leadGetsReport ? "text-xs font-normal text-emerald-700 dark:text-emerald-400" : "text-xs font-normal text-muted-foreground"}>
                    · {data.leadGetsReport ? "gets it" : "not sent"}
                  </span>
                </>
              ) : (
                <span className="font-normal text-muted-foreground">None</span>
              )}
            </dd>
          </div>
        </dl>

        {data.canEdit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="report-lead">Team lead</Label>
              <select
                id="report-lead"
                className={SELECT}
                value={data.teamLead?.id ?? ""}
                disabled={saving}
                onChange={(e) => void save({ teamLeadId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">No team lead</option>
                {data.teamLead && !data.candidates.some((c) => c.id === data.teamLead!.id) && (
                  <option value={data.teamLead.id}>{name(data.teamLead)} (no longer on the team)</option>
                )}
                {data.candidates.map((c) => <option key={c.id} value={c.id}>{c.name ?? c.email}</option>)}
              </select>
              {data.candidates.length === 0 && <p className="text-xs text-muted-foreground">Add people to the project with Manage team to choose a lead.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="report-lead-mode">Send the report to the team lead</Label>
              <select
                id="report-lead-mode"
                className={SELECT}
                value={choice}
                disabled={saving || !data.teamLead}
                onChange={(e) => void save({ teamLeadReport: e.target.value === "default" ? null : e.target.value === "on" })}
              >
                <option value="default">Use the default for all projects ({data.teamLeadsByDefault ? "send" : "don't send"})</option>
                <option value="on">Always send for this project</option>
                <option value="off">Never send for this project</option>
              </select>
              <p className="text-xs text-muted-foreground">
                The default is set in <Link href="/dashboard/settings/jobs" className="underline underline-offset-2 hover:text-foreground">Settings → Scheduled jobs</Link>.
              </p>
            </div>
          </div>
        )}
        {saving && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Saving…</p>}
      </CardContent>
    </Card>
  )
}
