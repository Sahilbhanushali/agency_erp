"use client"

import { useEffect } from "react"
import useSWR from "swr"
import { useChatUnread } from "@/components/chat/chat-provider"
import { useReminders } from "@/components/layout/pending-work-reminder"
import { useNotificationPrefs } from "@/components/notifications/use-notification-prefs"

const PREFIX = /^\(\d+\+?\)\s/
const unreadFetcher = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error("notifications unavailable")
  return (await res.json()) as unknown[]
}

/**
 * Puts what's waiting into the browser tab title — "(7) Tasks · itsmeDezino" — so it is
 * visible from another tab: reminders that need this person (their work + approvals),
 * unread notifications and unread chat. Re-applied whenever Next.js changes the title.
 */
export function TabTitleBadge() {
  const { data: reminders } = useReminders()
  const { data: unread } = useSWR("/api/notifications", unreadFetcher, { refreshInterval: 60_000, revalidateOnFocus: true })
  const chat = useChatUnread()
  // "Show counts" off in the person's notification settings: a plain title.
  const show = useNotificationPrefs().effective?.badges ?? true
  const work = reminders?.modules
  const count = (work ? work.tasks + work.posts + work.approvals : 0) + (Array.isArray(unread) ? unread.length : 0) + chat

  useEffect(() => {
    const label = count > 99 ? "99+" : String(count)
    const apply = () => {
      const base = document.title.replace(PREFIX, "")
      const want = show && count > 0 ? `(${label}) ${base}` : base
      if (document.title !== want) document.title = want
    }
    apply()
    const titleEl = document.querySelector("title")
    const observer = new MutationObserver(apply)
    if (titleEl) observer.observe(titleEl, { childList: true, characterData: true, subtree: true })
    // The <title> element itself is replaced on some navigations.
    observer.observe(document.head, { childList: true })
    return () => {
      observer.disconnect()
      document.title = document.title.replace(PREFIX, "")
    }
  }, [count, show])

  return null
}
