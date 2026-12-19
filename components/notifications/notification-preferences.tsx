"use client"

import toast from "react-hot-toast"
import { BellRing, Loader2, Mail, MonitorSmartphone, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { AlertSoundSettings } from "@/components/notifications/alert-sound-settings"
import { useNotificationPrefs, type PreferencesPatch } from "@/components/notifications/use-notification-prefs"
import { NOTIFICATION_CATEGORIES, type PopupMode } from "@/lib/notifications/preference-rules"
import { cn } from "@/lib/utils"

const POPUP_OPTIONS: { value: PopupMode; label: string; hint: string }[] = [
  { value: "always", label: "Open on every page load", hint: "Default. Also opens when something new arrives." },
  { value: "new", label: "Only when something new arrives", hint: "Stays a small button otherwise." },
  { value: "off", label: "Never open by itself", hint: "Just the small button in the corner." },
]

/**
 * Profile → Notifications: what reaches this person, and how. Every switch saves as it is
 * flipped (and rolls back if the save fails); anything never touched keeps the default,
 * which is how notifications worked before this screen existed.
 */
export function NotificationPreferencesPanel() {
  const { prefs, error, isLoading, update, reset, refresh } = useNotificationPrefs()

  const save = (patch: PreferencesPatch) =>
    update(patch).catch((e) => toast.error(e instanceof Error ? e.message : "Could not save your notification settings"))

  if (isLoading && !prefs) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-10 text-sm text-muted-foreground" aria-live="polite">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading your notification settings…
        </CardContent>
      </Card>
    )
  }
  if (!prefs) {
    return (
      <Card>
        <CardContent className="space-y-3 py-8 text-sm">
          <p className="font-medium">Could not load your notification settings</p>
          <p className="text-muted-foreground">{error instanceof Error ? error.message : "Check your connection and try again."} Until then the defaults apply.</p>
          <Button variant="outline" size="sm" onClick={() => location.reload()}>Try again</Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">What reaches you</CardTitle>
          <CardDescription>
            Choose, for each kind of update, whether it shows in the app (the bell, and desktop pop-ups if you turned
            those on) and whether it is emailed to you. Changes save straight away. Sign-in, invitation and password emails always send.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <table className="w-full text-sm">
            <caption className="sr-only">Notification channels by category</caption>
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="px-4 pb-2 text-left font-medium sm:px-0">Kind of update</th>
                <th scope="col" className="w-20 px-2 pb-2 font-medium sm:w-28">
                  <span className="inline-flex items-center gap-1"><BellRing className="size-3.5" aria-hidden="true" />In app</span>
                </th>
                <th scope="col" className="w-20 px-2 pb-2 font-medium sm:w-28">
                  <span className="inline-flex items-center gap-1"><Mail className="size-3.5" aria-hidden="true" />Email</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {NOTIFICATION_CATEGORIES.map((c) => {
                const value = prefs.categories[c.id]
                return (
                  <tr key={c.id} className="border-b border-border/60 last:border-0">
                    <th scope="row" className="px-4 py-3 text-left font-normal sm:px-0">
                      <p className="font-medium">{c.label}</p>
                      <p className="text-xs text-muted-foreground">{c.hint}</p>
                    </th>
                    <td className="px-2 py-3 text-center">
                      {c.inApp ? (
                        <Switch
                          checked={value.inApp}
                          onCheckedChange={(inApp) => save({ categories: { [c.id]: { ...value, inApp } } })}
                          aria-label={`${c.label} in the app`}
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground" title="Only sent by email">Email only</span>
                      )}
                    </td>
                    <td className="px-2 py-3 text-center">
                      <Switch
                        checked={value.email}
                        onCheckedChange={(email) => save({ categories: { [c.id]: { ...value, email } } })}
                        aria-label={`${c.label} by email`}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Reminders popup &amp; sound</CardTitle>
          <CardDescription>The panel in the bottom-right corner that lists your tasks, approvals and updates, and the sound it makes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">When should it open?</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {POPUP_OPTIONS.map((o) => {
                const active = prefs.popup === o.value
                return (
                  <label
                    key={o.value}
                    className={cn(
                      "flex min-h-11 cursor-pointer gap-2.5 rounded-lg border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                      active ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
                    )}
                  >
                    <input
                      type="radio"
                      name="popup-mode"
                      value={o.value}
                      checked={active}
                      onChange={() => save({ popup: o.value })}
                      className="mt-0.5 size-4 accent-primary"
                    />
                    <span>
                      <span className="block font-medium">{o.label}</span>
                      <span className="block text-xs text-muted-foreground">{o.hint}</span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <AlertSoundSettings prefs={prefs} save={save} refresh={refresh} />

          <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
            <div>
              <label htmlFor="pref-badges" className="flex items-center gap-1.5 text-sm font-medium">
                <MonitorSmartphone className="size-4" aria-hidden="true" /> Show counts
              </label>
              <p className="text-xs text-muted-foreground">The number in the browser tab title and on My Tasks, Projects and Pending Approvals in the sidebar.</p>
            </div>
            <Switch id="pref-badges" checked={prefs.badges} onCheckedChange={(badges) => save({ badges })} />
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            reset()
              .then(() => toast.success("Notification settings are back to the defaults"))
              .catch(() => toast.error("Could not reset your notification settings"))
          }
        >
          <RotateCcw className="mr-1.5 size-3.5" aria-hidden="true" /> Reset to defaults
        </Button>
      </div>
    </div>
  )
}
