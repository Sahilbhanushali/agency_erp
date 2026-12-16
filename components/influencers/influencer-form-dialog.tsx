"use client"

import { useEffect } from "react"
import { Controller, useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import toast from "react-hot-toast"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { handleFromInstagram, parseFollowers } from "@/lib/influencers/import"
import { FIT_LABEL, formatFollowers, STATUS_LABEL, STATUS_ORDER } from "./labels"

const NONE = "__none__"

const schema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(160),
  instagram: z.string().trim().max(500).refine((v) => v === "" || !!handleFromInstagram(v), "Paste the profile link or the @username"),
  followers: z.string().trim().refine((v) => v === "" || parseFollowers(v) !== null, "Use a number like 54800 or 54.8k"),
  phone: z.string().trim().max(40).refine((v) => v === "" || v.replace(/\D/g, "").length >= 7, "Enter a full phone number"),
  email: z.string().trim().max(191).refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), "Enter a valid email"),
  location: z.string().trim().max(120),
  niches: z.string().trim().max(300),
  realEstateFit: z.string(),
  status: z.string(),
  rateNote: z.string().trim().max(300),
  notes: z.string().trim().max(5_000),
})
type Values = z.infer<typeof schema>

export interface EditableInfluencer {
  id: string
  name: string
  handle: string | null
  followers: number | null
  phone?: string | null
  email?: string | null
  location: string | null
  niches: string | null
  realEstateFit: string | null
  status: string
  rateNote: string | null
  notes?: string | null
}

const toValues = (i?: EditableInfluencer | null): Values => ({
  name: i?.name ?? "",
  instagram: i?.handle ? `@${i.handle}` : "",
  followers: i?.followers != null ? String(i.followers) : "",
  phone: i?.phone ?? "",
  email: i?.email ?? "",
  location: i?.location ?? "",
  niches: i?.niches ?? "",
  realEstateFit: i?.realEstateFit ?? NONE,
  status: i?.status ?? "NOT_APPROACHED",
  rateNote: i?.rateNote ?? "",
  notes: i?.notes ?? "",
})

/** Add or edit an influencer. Contact fields appear only for people allowed to see them. */
export function InfluencerFormDialog({
  open, onOpenChange, influencer, canReveal, onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  influencer?: EditableInfluencer | null
  canReveal: boolean
  onSaved: (saved: { id: string }) => void
}) {
  const editing = !!influencer
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(influencer) })
  const { register, handleSubmit, control, reset, setError, watch, formState: { errors, isSubmitting } } = form

  useEffect(() => {
    if (open) reset(toValues(influencer))
  }, [open, influencer, reset])

  const followersPreview = parseFollowers(watch("followers"))

  const submit = handleSubmit(async (v) => {
    const payload: Record<string, unknown> = {
      name: v.name,
      handle: handleFromInstagram(v.instagram) ?? "",
      followers: v.followers ? parseFollowers(v.followers) : null,
      location: v.location,
      niches: v.niches,
      realEstateFit: v.realEstateFit === NONE ? null : v.realEstateFit,
      status: v.status,
      rateNote: v.rateNote,
      notes: v.notes,
      ...(canReveal ? { phone: v.phone, email: v.email } : {}),
    }
    const res = await fetch(editing ? `/api/influencers/${influencer!.id}` : "/api/influencers", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      const fields = (body.fields ?? {}) as Record<string, string[]>
      const map: Record<string, keyof Values> = { handle: "instagram" }
      let placed = false
      for (const [k, msgs] of Object.entries(fields)) {
        const key = (map[k] ?? k) as keyof Values
        if (key in schema.shape && msgs?.[0]) {
          setError(key, { message: msgs[0] })
          placed = true
        }
      }
      if (!placed) setError("root", { message: body.error ?? "Could not save" })
      return
    }
    toast.success(editing ? "Saved" : `${v.name} added`)
    onOpenChange(false)
    onSaved(body)
  })

  const field = (id: keyof Values, label: string, input: React.ReactNode, hint?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`inf-${id}`}>{label}</Label>
      {input}
      {errors[id] ? (
        <p id={`inf-${id}-error`} className="text-xs text-destructive">{errors[id]?.message}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
  const aria = (id: keyof Values) => ({ id: `inf-${id}`, "aria-invalid": !!errors[id], "aria-describedby": errors[id] ? `inf-${id}-error` : undefined })

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${influencer!.name}` : "Add influencer"}</DialogTitle>
            <DialogDescription>The Instagram username is how duplicates are spotted, so add it when you have it.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4 sm:grid-cols-2">
            {field("name", "Name", <Input {...register("name")} {...aria("name")} maxLength={160} autoFocus />)}
            {field("instagram", "Instagram", <Input {...register("instagram")} {...aria("instagram")} placeholder="@username or profile link" />)}
            {field("followers", "Followers", <Input {...register("followers")} {...aria("followers")} inputMode="decimal" placeholder="e.g. 54.8k" />,
              followersPreview !== null ? `= ${followersPreview.toLocaleString("en-IN")} (${formatFollowers(followersPreview)})` : undefined)}
            {field("location", "Location", <Input {...register("location")} {...aria("location")} placeholder="e.g. Mumbai" />)}
            {canReveal && field("phone", "Phone", <Input {...register("phone")} {...aria("phone")} type="tel" inputMode="tel" />)}
            {canReveal && field("email", "Email", <Input {...register("email")} {...aria("email")} type="email" />)}
            <div className="sm:col-span-2">
              {field("niches", "Niche / content categories", <Input {...register("niches")} {...aria("niches")} placeholder="e.g. Beauty | Lifestyle | Travel" />)}
            </div>
            {field("status", "Outreach status", (
              <Controller control={control} name="status" render={({ field: f }) => (
                <Select value={f.value} onValueChange={f.onChange}>
                  <SelectTrigger id="inf-status"><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS_ORDER.map((s) => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}</SelectContent>
                </Select>
              )} />
            ))}
            {field("realEstateFit", "Fit for real-estate reels", (
              <Controller control={control} name="realEstateFit" render={({ field: f }) => (
                <Select value={f.value} onValueChange={f.onChange}>
                  <SelectTrigger id="inf-realEstateFit"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not assessed</SelectItem>
                    {Object.entries(FIT_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
                  </SelectContent>
                </Select>
              )} />
            ))}
            <div className="sm:col-span-2">
              {field("rateNote", "Rate", <Input {...register("rateNote")} {...aria("rateNote")} placeholder="e.g. ₹12K for a full-day shoot" />)}
            </div>
            <div className="sm:col-span-2">
              {field("notes", "Notes", <Textarea {...register("notes")} {...aria("notes")} rows={4} placeholder="Conversation history, manager contact, availability…" />)}
            </div>
          </div>

          {errors.root && <p role="alert" className="mb-3 text-sm text-destructive">{errors.root.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              {editing ? "Save changes" : "Add influencer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
