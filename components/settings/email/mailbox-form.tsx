"use client"

import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import toast from "react-hot-toast"
import { AlertTriangle, CheckCircle2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

/* eslint-disable @typescript-eslint/no-explicit-any -- mailbox/preset payloads */

const formSchema = z.object({
  preset: z.string(),
  host: z.string().trim().min(3, "Enter the SMTP server").regex(/^[a-z0-9.-]+$/i, "Server name only, e.g. smtp.hostinger.com"),
  port: z.coerce.number({ invalid_type_error: "Enter a port" }).int().min(1).max(65535),
  encryption: z.enum(["SSL", "TLS", "NONE"]),
  username: z.string().trim().email("Enter the full mailbox address, e.g. priya@yourdomain.com"),
  password: z.string().max(500).optional(),
  fromName: z.string().trim().max(120).optional(),
  isActive: z.boolean(),
})
type FormValues = z.infer<typeof formSchema>

/**
 * Mailbox fields + "Save & test", shared by Settings → Email (an admin for anyone) and
 * Profile → Mailbox (a person for themselves). `endpoint` is the PUT target.
 */
export function MailboxForm({
  endpoint,
  existing,
  defaultEmail,
  personName,
  presets,
  onSaved,
  onCancel,
}: {
  endpoint: string
  existing: any | null
  defaultEmail?: string | null
  personName?: string | null
  presets: Record<string, any>
  onSaved: (verified: boolean) => void
  onCancel?: () => void
}) {
  // Starting values are given up front: the provider/security selects are controlled and
  // render empty if their first value is undefined.
  const initial = (): FormValues => ({
    preset: existing ? "custom" : "hostinger",
    host: existing?.host ?? presets.hostinger.host,
    port: existing?.port ?? presets.hostinger.port,
    encryption: existing?.encryption ?? presets.hostinger.encryption,
    username: existing?.username ?? defaultEmail ?? "",
    password: "",
    fromName: existing?.fromName ?? "",
    isActive: existing?.isActive ?? true,
  })
  const form = useForm<FormValues>({
    defaultValues: initial(),
    resolver: zodResolver(formSchema.superRefine((v, ctx) => {
      if (!existing && !v.password) ctx.addIssue({ code: "custom", path: ["password"], message: "Enter the mailbox password" })
    })),
  })
  const [result, setResult] = useState<{ verified: boolean; error: string | null } | null>(null)
  useEffect(() => {
    setResult(null)
    form.reset(initial())
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-seed only when the mailbox changes
  }, [existing, presets, defaultEmail, form])
  const applyPreset = (key: string) => {
    form.setValue("preset", key)
    const p = presets[key]
    if (p) {
      form.setValue("host", p.host, { shouldValidate: true })
      form.setValue("port", p.port, { shouldValidate: true })
      form.setValue("encryption", p.encryption)
    }
  }
  const submit = form.handleSubmit(async (v) => {
    const res = await fetch(endpoint, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host: v.host, port: v.port, encryption: v.encryption, username: v.username, password: v.password || undefined, fromName: v.fromName || null, isActive: v.isActive }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(body.error ?? "Could not save the mailbox")
    setResult({ verified: body.verified, error: body.error })
    form.setValue("password", "")
    if (body.verified) toast.success("Mailbox works — mail will be sent from it")
    onSaved(body.verified)
  })
  const err = form.formState.errors
  const a11y = (id: keyof FormValues) => ({ id: `mb-${id}`, "aria-invalid": !!err[id], "aria-describedby": err[id] ? `mb-${id}-err` : undefined })
  const Err = ({ k }: { k: keyof FormValues }) => (err[k] ? <p id={`mb-${k}-err`} role="alert" className="text-xs text-destructive">{err[k]?.message as string}</p> : null)
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="mb-preset">Provider</Label>
        <Select value={form.watch("preset")} onValueChange={applyPreset}>
          <SelectTrigger id="mb-preset"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(presets).map(([k, p]) => <SelectItem key={k} value={k}>{p.label}</SelectItem>)}
            <SelectItem value="custom">Other (enter server details)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="mb-username">Mailbox address (login)</Label>
        <Input {...a11y("username")} type="email" autoComplete="off" {...form.register("username")} />
        <Err k="username" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="mb-password">Password</Label>
        <Input {...a11y("password")} type="password" autoComplete="new-password" placeholder={existing ? "Leave blank to keep the saved password" : "Mailbox password"} {...form.register("password")} />
        <Err k="password" />
        <p className="text-xs text-muted-foreground">Stored encrypted and never shown again.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_96px_120px]">
        <div className="space-y-1.5">
          <Label htmlFor="mb-host">SMTP server</Label>
          <Input {...a11y("host")} {...form.register("host")} />
          <Err k="host" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mb-port">Port</Label>
          <Input {...a11y("port")} type="number" inputMode="numeric" {...form.register("port")} />
          <Err k="port" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mb-encryption">Security</Label>
          <Select value={form.watch("encryption")} onValueChange={(v) => form.setValue("encryption", v as FormValues["encryption"])}>
            <SelectTrigger id="mb-encryption"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="SSL">SSL (465)</SelectItem>
              <SelectItem value="TLS">STARTTLS (587)</SelectItem>
              <SelectItem value="NONE">None</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="mb-fromName">Sender name <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Input {...a11y("fromName")} placeholder={`${personName ?? "Your name"} — your organization`} {...form.register("fromName")} />
      </div>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
        <Label htmlFor="mb-active" className="font-normal">Send mail from this mailbox</Label>
        <Switch id="mb-active" checked={form.watch("isActive") ?? true} onCheckedChange={(c) => form.setValue("isActive", c)} />
      </div>
      {result && !result.verified && (
        <div role="alert" className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">Saved, but the mail server refused the login</p>
            <p className="text-muted-foreground">{result.error}</p>
            <p className="mt-1 text-muted-foreground">Check the password, or for Hostinger that the mailbox exists in hPanel → Emails. Until it works, mail goes from the organization mailbox.</p>
          </div>
        </div>
      )}
      {result?.verified && (
        <p role="status" className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="size-4" aria-hidden="true" /> Login works. Mail will be sent from {form.getValues("username")}.
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>{result ? "Close" : "Cancel"}</Button>}
        <Button type="submit" loading={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Testing login…" : "Save & test"}</Button>
      </div>
    </form>
  )
}
