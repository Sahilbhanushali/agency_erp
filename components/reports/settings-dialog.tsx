"use client"

import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import toast from "react-hot-toast"
import { Settings2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

const n = z.coerce.number({ invalid_type_error: "Enter a number" })
const schema = z
  .object({
    completion: n.min(0).max(100), onTime: n.min(0).max(100), quality: n.min(0).max(100), priority: n.min(0).max(100), workload: n.min(0).max(100),
    low: n.int().min(0), high: n.int().min(1), overloaded: n.int().min(1), minSample: n.int().min(1),
  })
  .refine((v) => Math.round(v.completion + v.onTime + v.quality + v.priority + v.workload) === 100, { message: "Weights must add up to 100", path: ["workload"] })
  .refine((v) => v.low < v.high, { message: "Must be more than “low”", path: ["high"] })
  .refine((v) => v.high < v.overloaded, { message: "Must be more than “high”", path: ["overloaded"] })
type Values = z.infer<typeof schema>

const WEIGHT_FIELDS = [
  ["completion", "Completion rate"],
  ["onTime", "On-time completion"],
  ["quality", "First-time quality (no rework)"],
  ["priority", "High-priority delivery"],
  ["workload", "Keeping work current (not overdue)"],
] as const
const THRESHOLD_FIELDS = [
  ["low", "Low workload: fewer than … open items"],
  ["high", "High workload: … or more open items"],
  ["overloaded", "Overloaded: … or more open items"],
  ["minSample", "Minimum items before a score is shown"],
] as const

export function ReportSettingsDialog({
  settings,
  onSaved,
}: {
  settings: { weights: Record<string, number>; thresholds: Record<string, number> }
  onSaved: () => void
}) {
  const [open, setOpen] = useState(false)
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { ...settings.weights, ...settings.thresholds } as Values })
  useEffect(() => {
    if (open) form.reset({ ...settings.weights, ...settings.thresholds } as Values)
  }, [open, settings, form])
  const total = WEIGHT_FIELDS.reduce((a, [k]) => a + (Number(form.watch(k)) || 0), 0)

  const submit = form.handleSubmit(async (v) => {
    const res = await fetch("/api/reports/performance/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        weights: { completion: v.completion, onTime: v.onTime, quality: v.quality, priority: v.priority, workload: v.workload },
        thresholds: { low: v.low, high: v.high, overloaded: v.overloaded, minSample: v.minSample },
      }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(body.error ?? "Could not save the settings")
    toast.success("Report settings saved")
    setOpen(false)
    onSaved()
  })

  const field = (key: keyof Values, label: string) => {
    const err = form.formState.errors[key]?.message
    return (
      <div key={key} className="grid grid-cols-[1fr_88px] items-center gap-2">
        <Label htmlFor={`rs-${key}`} className="text-xs font-normal">{label}</Label>
        <Input id={`rs-${key}`} type="number" inputMode="numeric" className="h-8 text-xs" aria-invalid={!!err} aria-describedby={err ? `rs-${key}-err` : undefined} {...form.register(key)} />
        {err && <p id={`rs-${key}-err`} role="alert" className="col-span-2 text-xs text-destructive">{err}</p>}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 text-xs">
          <Settings2 aria-hidden="true" /> Metric settings
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Performance metric settings</DialogTitle>
          <DialogDescription className="text-xs">
            Weights of the internal performance score (must total 100) and workload thresholds. Changes apply to every report and are audited.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5" noValidate>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-semibold">Score weights (%) · total <span className={total === 100 ? "text-foreground" : "text-destructive"}>{total}</span></legend>
            {WEIGHT_FIELDS.map(([k, l]) => field(k, l))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-semibold">Workload thresholds</legend>
            {THRESHOLD_FIELDS.map(([k, l]) => field(k, l))}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={form.formState.isSubmitting}>Save settings</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
