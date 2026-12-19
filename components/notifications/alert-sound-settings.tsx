"use client"

import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { Loader2, Play, Trash2, Upload, Volume1, Volume2, VolumeX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { audioDuration, playAlertSound } from "@/components/layout/alert-sound"
import { soundOptions, type PreferencesPatch } from "@/components/notifications/use-notification-prefs"
import {
  ALERT_TONES, CUSTOM_SOUND_ACCEPT, CUSTOM_SOUND_MAX_BYTES, CUSTOM_SOUND_MAX_SECONDS,
  type AlertKind, type AlertTone, type NotificationPreferencesView,
} from "@/lib/notifications/preference-rules"
import { cn } from "@/lib/utils"

const KINDS: { kind: AlertKind; label: string; hint: string }[] = [
  { kind: "normal", label: "New items", hint: "Something new was assigned to you or is waiting for your approval." },
  { kind: "urgent", label: "Urgent items", hint: "Something is overdue, or your work was sent back." },
]

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/**
 * Alert sound settings: on/off, volume, and a tone for each kind of alert — one of the
 * built-in tones or the person's own uploaded file. Every choice plays a preview, so
 * people pick by ear.
 */
export function AlertSoundSettings({
  prefs,
  save,
  refresh,
}: {
  prefs: NotificationPreferencesView
  save: (patch: PreferencesPatch) => Promise<unknown>
  refresh: () => Promise<unknown>
}) {
  const [volume, setVolume] = useState(prefs.volume)
  useEffect(() => setVolume(prefs.volume), [prefs.volume])
  const preview = (kind: AlertKind, over: Partial<NotificationPreferencesView> = {}) =>
    void playAlertSound(kind, { ...soundOptions({ ...prefs, ...over }, kind), preview: true })

  const VolumeIcon = volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2

  return (
    <div className="space-y-5 border-t border-border pt-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <label htmlFor="pref-sound" className="flex items-center gap-1.5 text-sm font-medium">
            <Volume2 className="size-4" aria-hidden="true" /> Alert sound
          </label>
          <p className="text-xs text-muted-foreground">Plays when something new lands in your reminders. Choose a sound for each kind below.</p>
        </div>
        <Switch id="pref-sound" checked={prefs.sound} onCheckedChange={(sound) => save({ sound })} />
      </div>

      <div className={cn("space-y-5", !prefs.sound && "pointer-events-none opacity-50")} aria-disabled={!prefs.sound}>
        <div>
          <label htmlFor="pref-volume" className="mb-1.5 flex items-center justify-between text-sm font-medium">
            <span className="flex items-center gap-1.5"><VolumeIcon className="size-4" aria-hidden="true" /> Volume</span>
            <span className="text-xs tabular-nums text-muted-foreground">{volume}%</span>
          </label>
          <input
            id="pref-volume"
            type="range"
            min={0}
            max={100}
            step={5}
            value={volume}
            disabled={!prefs.sound}
            onChange={(e) => setVolume(Number(e.target.value))}
            // Saved (and previewed) when the person lets go, not on every step of a drag.
            onPointerUp={() => volume !== prefs.volume && save({ volume }).then(() => preview("normal", { volume }))}
            onKeyUp={() => volume !== prefs.volume && save({ volume })}
            className="h-11 w-full cursor-pointer accent-primary"
          />
        </div>

        {KINDS.map(({ kind, label, hint }) => (
          <ToneChooser key={kind} kind={kind} label={label} hint={hint} prefs={prefs} save={save} refresh={refresh} preview={preview} />
        ))}
      </div>
    </div>
  )
}

function ToneChooser({
  kind, label, hint, prefs, save, refresh, preview,
}: {
  kind: AlertKind
  label: string
  hint: string
  prefs: NotificationPreferencesView
  save: (patch: PreferencesPatch) => Promise<unknown>
  refresh: () => Promise<unknown>
  preview: (kind: AlertKind, over?: Partial<NotificationPreferencesView>) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const custom = prefs.customSounds[kind]
  const current = prefs.tones[kind]

  const choose = (tone: AlertTone) => {
    if (tone === "custom" && !custom) {
      fileRef.current?.click()
      return
    }
    const tones = { ...prefs.tones, [kind]: tone }
    void save({ tones: { [kind]: tone } })
    preview(kind, { tones })
  }

  const upload = async (file: File) => {
    if (file.size > CUSTOM_SOUND_MAX_BYTES) {
      toast.error("That file is over 1 MB. Use a shorter clip.")
      return
    }
    const seconds = await audioDuration(file)
    if (seconds === null) {
      toast.error("Your browser can't play that file. Use MP3, WAV, OGG, WebM or M4A.")
      return
    }
    if (seconds > CUSTOM_SOUND_MAX_SECONDS) {
      toast.error(`That sound is ${Math.round(seconds)} seconds long. Keep it under ${CUSTOM_SOUND_MAX_SECONDS} seconds.`)
      return
    }
    setBusy("upload")
    try {
      const form = new FormData()
      form.append("file", file)
      const res = await fetch(`/api/me/notification-sound?kind=${kind}`, { method: "POST", body: form })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? "Could not upload your sound")
      await save({ tones: { [kind]: "custom" } })
      const next = (await refresh()) as NotificationPreferencesView | undefined
      if (next) preview(kind, next)
      toast.success(`“${body.name}” is now your ${label.toLowerCase()} sound`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not upload your sound")
    } finally {
      setBusy(null)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const remove = async () => {
    setBusy("remove")
    try {
      const res = await fetch(`/api/me/notification-sound?kind=${kind}`, { method: "DELETE" })
      if (!res.ok && res.status !== 404) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? "Could not remove your sound")
      }
      if (current === "custom") await save({ tones: { [kind]: kind === "urgent" ? "alarm" : "chime" } })
      await refresh()
      toast.success("Your sound was removed")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove your sound")
    } finally {
      setBusy(null)
      setConfirmRemove(false)
    }
  }

  return (
    <fieldset className="rounded-xl border border-border p-3 sm:p-4">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      <p className="mb-3 text-xs text-muted-foreground">{hint}</p>
      <div role="radiogroup" aria-label={`${label} sound`} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ALERT_TONES.map((t) => {
          const active = current === t.id
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(t.id)}
              className={cn(
                "flex min-h-11 flex-col items-start rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
              )}
            >
              <span className="flex items-center gap-1.5 font-medium">
                {t.id === "custom" ? <Upload className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
                {t.label}
              </span>
              <span className="text-[11px] leading-tight text-muted-foreground">
                {t.id === "custom" && custom ? custom.name : t.id === "custom" ? "Upload MP3, WAV…" : t.hint}
              </span>
            </button>
          )
        })}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={CUSTOM_SOUND_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label={`Upload your own ${label.toLowerCase()} sound`}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void upload(file)
        }}
      />

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {custom ? (
          <>
            <span className="min-w-0 truncate">
              Your sound: <span className="font-medium text-foreground">{custom.name}</span> · {kb(custom.size)}
            </span>
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => preview(kind, { tones: { ...prefs.tones, [kind]: "custom" } })}>
              <Play className="mr-1 size-3.5" aria-hidden="true" /> Play
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-8" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
              {busy === "upload" ? <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" /> : <Upload className="mr-1 size-3.5" aria-hidden="true" />}
              Replace
            </Button>
            <Button type="button" variant="ghost" size="sm" className="h-8 text-destructive hover:text-destructive" disabled={busy !== null} onClick={() => setConfirmRemove(true)}>
              <Trash2 className="mr-1 size-3.5" aria-hidden="true" /> Remove
            </Button>
          </>
        ) : (
          <>
            <span>Or use your own: up to 1 MB and {CUSTOM_SOUND_MAX_SECONDS} seconds.</span>
            <Button type="button" variant="outline" size="sm" className="h-8" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
              {busy === "upload" ? <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" /> : <Upload className="mr-1 size-3.5" aria-hidden="true" />}
              Upload a sound
            </Button>
          </>
        )}
      </div>

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove “{custom?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Your {label.toLowerCase()} will play the {kind === "urgent" ? "Alarm" : "Chime"} tone instead. You can upload a sound again at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === "remove"}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void remove()
              }}
              disabled={busy === "remove"}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busy === "remove" && <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />}
              Remove sound
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </fieldset>
  )
}
