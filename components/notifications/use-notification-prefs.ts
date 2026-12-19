"use client"

import { useCallback } from "react"
import useSWR, { useSWRConfig } from "swr"
import { customSoundUrl, type AlertSoundOptions } from "@/components/layout/alert-sound"
import {
  defaultPreferences,
  type AlertKind,
  type NotificationPreferences,
  type NotificationPreferencesView,
} from "@/lib/notifications/preference-rules"

export const NOTIFICATION_PREFS_KEY = "/api/me/notification-preferences"

const fetcher = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error("Could not load your notification settings")
  return (await res.json()) as NotificationPreferencesView
}

const defaultView = (): NotificationPreferencesView => ({ ...defaultPreferences(), customSounds: {} })

/** How to play the alert for `kind` under these settings: tone, volume, and the uploaded file. */
export function soundOptions(prefs: NotificationPreferencesView | undefined, kind: AlertKind): AlertSoundOptions {
  if (!prefs) return {}
  const custom = prefs.customSounds[kind]
  return {
    tone: prefs.tones[kind],
    volume: prefs.volume,
    customUrl: custom ? customSoundUrl(kind, custom.version) : null,
  }
}

/** A change to send: any subset, categories one at a time. */
export type PreferencesPatch = Partial<Omit<NotificationPreferences, "categories" | "tones">> & {
  categories?: Partial<NotificationPreferences["categories"]>
  tones?: Partial<NotificationPreferences["tones"]>
}

/**
 * The signed-in person's notification settings, shared by the settings tab, the reminder
 * popup, the tab title and the sidebar (one request). `update` shows the change at once
 * and rolls it back if the server refuses.
 */
export function useNotificationPrefs() {
  const { data, error, isLoading, mutate } = useSWR<NotificationPreferencesView>(NOTIFICATION_PREFS_KEY, fetcher, {
    revalidateOnFocus: true,
  })

  const { mutate: mutateKey } = useSWRConfig()
  const send = useCallback(
    async (method: "PATCH" | "DELETE", patch?: PreferencesPatch) => {
      const res = await fetch(NOTIFICATION_PREFS_KEY, {
        method,
        headers: patch ? { "Content-Type": "application/json" } : undefined,
        body: patch ? JSON.stringify(patch) : undefined,
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? "Could not save your notification settings")
      // The unread list (tab count, desktop pop-ups) is filtered by these settings.
      void mutateKey("/api/notifications")
      return body as NotificationPreferencesView
    },
    [mutateKey],
  )

  const update = useCallback(
    (patch: PreferencesPatch) => {
      const optimistic = (cur?: NotificationPreferencesView): NotificationPreferencesView => {
        const base = cur ?? defaultView()
        return {
          ...base,
          ...patch,
          categories: { ...base.categories, ...(patch.categories ?? {}) } as NotificationPreferences["categories"],
          tones: { ...base.tones, ...(patch.tones ?? {}) },
        }
      }
      return mutate(() => send("PATCH", patch), { optimisticData: optimistic, rollbackOnError: true, populateCache: true, revalidate: false })
    },
    [mutate, send],
  )

  const reset = useCallback(() => mutate(() => send("DELETE"), { populateCache: true, revalidate: false }), [mutate, send])

  /** What to act on: the saved settings, or the defaults if they could not be loaded. */
  const effective = data ?? (error ? defaultView() : undefined)
  /** Re-read after an upload or removal of a custom sound (those have their own endpoint). */
  const refresh = useCallback(() => mutate(), [mutate])
  return { prefs: data, effective, error, isLoading, update, reset, refresh }
}
