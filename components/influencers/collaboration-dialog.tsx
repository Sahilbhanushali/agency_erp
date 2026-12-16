"use client"

import { useEffect, useState } from "react"
import useSWR from "swr"
import { Controller, useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import toast from "react-hot-toast"
import { Loader2 } from "lucide-react"
import { PostPicker } from "@/components/posts/post-picker"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { COLLAB_LABEL } from "./labels"

export interface Collaboration {
  id: string
  title: string
  status: string
  fee: string | null
  deliverables: string | null
  dueDate: string | null
  notes: string | null
  client: { id: string; name: string } | null
  project: { id: string; name: string } | null
  post: { id: string; title: string } | null
}

const NONE = "__none__"

const schema = z.object({
  title: z.string().trim().min(1, "Describe the collaboration").max(200),
  status: z.string(),
  fee: z.string().trim().refine((v) => v === "" || (Number.isFinite(Number(v)) && Number(v) >= 0), "Enter an amount in rupees"),
  dueDate: z.string(),
  projectId: z.string(),
  postId: z.string().nullable(),
  deliverables: z.string().trim().max(2_000),
  notes: z.string().trim().max(2_000),
})
type Values = z.infer<typeof schema>

const toValues = (c?: Collaboration | null): Values => ({
  title: c?.title ?? "",
  status: c?.status ?? "PROPOSED",
  fee: c?.fee ? String(Number(c.fee)) : "",
  dueDate: c?.dueDate ? c.dueDate.slice(0, 10) : "",
  projectId: c?.project?.id ?? NONE,
  postId: c?.post?.id ?? null,
  deliverables: c?.deliverables ?? "",
  notes: c?.notes ?? "",
})

const fetcher = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : { projects: [] }))

/** Add or edit a collaboration. The client is taken from the campaign on the server. */
export function CollaborationDialog({
  influencerId, collaboration, open, onOpenChange, onSaved,
}: {
  influencerId: string
  collaboration: Collaboration | null
  open: boolean
  onOpenChange: (o: boolean) => void
  onSaved: () => void
}) {
  const editing = !!collaboration
  const { data: projects } = useSWR<{ projects: { id: string; name: string; client: string | null }[] }>(open ? "/api/projects?view=options" : null, fetcher)
  const { register, handleSubmit, control, reset, watch, setValue, setError, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(collaboration) })
  useEffect(() => {
    if (open) reset(toValues(collaboration))
  }, [open, collaboration, reset])
  const projectId = watch("projectId")
  // A post's campaign, so the campaign select can name it even if it isn't in the options.
  const [pickedProject, setPickedProject] = useState<{ id: string; name: string } | null>(null)
  useEffect(() => {
    if (open) setPickedProject(null)
  }, [open])
  const knownProjects = projects?.projects ?? []
  const extraProject = [pickedProject, collaboration?.project].find((p) => p && !knownProjects.some((k) => k.id === p.id)) ?? null

  const submit = handleSubmit(async (v) => {
    const payload = {
      title: v.title,
      status: v.status,
      fee: v.fee === "" ? null : Number(v.fee),
      dueDate: v.dueDate || null,
      projectId: v.projectId === NONE ? null : v.projectId,
      postId: v.postId,
      deliverables: v.deliverables,
      notes: v.notes,
    }
    const url = editing ? `/api/influencers/${influencerId}/collaborations/${collaboration!.id}` : `/api/influencers/${influencerId}/collaborations`
    const res = await fetch(url, { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError("root", { message: body.error ?? "Could not save" })
      return
    }
    toast.success(editing ? "Collaboration saved" : "Collaboration added")
    onOpenChange(false)
    onSaved()
  })

  const err = (k: keyof Values) => errors[k] && <p id={`collab-${k}-error`} className="text-xs text-destructive">{errors[k]?.message}</p>

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit collaboration" : "Add collaboration"}</DialogTitle>
            <DialogDescription>Link it to the client&apos;s campaign and, if there is one, the post it is for.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="collab-title">What is it?</Label>
              <Input id="collab-title" {...register("title")} placeholder="e.g. Site-visit reel for Skyline Towers" aria-invalid={!!errors.title} aria-describedby={errors.title ? "collab-title-error" : undefined} autoFocus />
              {err("title")}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="collab-status">Status</Label>
              <Controller control={control} name="status" render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="collab-status"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(COLLAB_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                </Select>
              )} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="collab-fee">Fee (₹)</Label>
              <Input id="collab-fee" {...register("fee")} inputMode="decimal" placeholder="e.g. 12000" aria-invalid={!!errors.fee} aria-describedby={errors.fee ? "collab-fee-error" : undefined} />
              {err("fee")}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="collab-project">Campaign</Label>
              <Controller control={control} name="projectId" render={({ field }) => (
                <Select value={field.value} onValueChange={(v) => { field.onChange(v); setValue("postId", null) }}>
                  <SelectTrigger id="collab-project"><SelectValue placeholder={projects ? "Choose a campaign" : "Loading…"} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>No campaign</SelectItem>
                    {knownProjects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}{p.client ? ` · ${p.client}` : ""}</SelectItem>)}
                    {extraProject && <SelectItem value={extraProject.id}>{extraProject.name}</SelectItem>}
                  </SelectContent>
                </Select>
              )} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="collab-due">Due</Label>
              <Input id="collab-due" type="date" {...register("dueDate")} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="collab-post">Post <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Controller control={control} name="postId" render={({ field }) => (
                <PostPicker
                  id="collab-post"
                  value={field.value}
                  onChange={(postId, post) => {
                    field.onChange(postId)
                    // The collaboration belongs to the post's campaign; keep the two in step.
                    if (post) {
                      setPickedProject(post.project)
                      setValue("projectId", post.project.id)
                    }
                  }}
                  projectId={projectId === NONE ? null : projectId}
                />
              )} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="collab-deliverables">Deliverables</Label>
              <Textarea id="collab-deliverables" {...register("deliverables")} rows={3} placeholder="e.g. 1 reel + 3 stories, raw footage, usage rights for 3 months" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="collab-notes">Notes</Label>
              <Textarea id="collab-notes" {...register("notes")} rows={2} />
            </div>
          </div>
          {errors.root && <p role="alert" className="mb-3 text-sm text-destructive">{errors.root.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              {editing ? "Save" : "Add collaboration"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
