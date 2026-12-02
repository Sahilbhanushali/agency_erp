"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { format, isToday, isYesterday } from "date-fns"
import { AlertCircle, ArrowLeft, Eye, Loader2, Search, ShieldAlert, Users, X } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { MessageBubble } from "./message-bubble"
import type { ChatMessage } from "./types"

interface Person {
  id: number
  name: string
  avatar: string | null
}

interface OverseenConversation {
  id: string
  type: "DIRECT" | "GROUP"
  name: string | null
  avatarUrl: string | null
  memberCount: number
  members: Person[]
  lastMessageAt: string
  lastMessage: ChatMessage | null
}

interface ThreadDetail {
  id: string
  type: "DIRECT" | "GROUP"
  name: string | null
  avatarUrl: string | null
  createdAt: string
  createdBy: { id: number; name: string } | null
  members: (Person & { role: "MEMBER" | "ADMIN" })[]
  formerMembers: Person[]
}

const SEARCH_DELAY_MS = 300
/** How close to the edge of a scroll area the next page starts loading. */
const SCROLL_THRESHOLD_PX = 160
const noop = () => {}
const NO_ACTIONS = { edit: false, delete: false, react: false, forward: false }

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? "Something went wrong")
  return body as T
}

function listTime(iso: string) {
  const d = new Date(iso)
  if (isToday(d)) return format(d, "HH:mm")
  if (isYesterday(d)) return "Yesterday"
  return format(d, "dd MMM yy")
}

function preview(m: ChatMessage | null) {
  if (!m) return "No messages yet"
  if (m.deletedAt) return "Message deleted"
  const who = m.sender ? `${m.sender.name}: ` : ""
  return who + (m.body ?? (m.attachments.length ? "Attachment" : ""))
}

/**
 * Chat oversight: every direct and group conversation, read-only. The server enforces
 * chat_oversight:read on every request and logs each conversation opened; this screen
 * offers no way to send, react or mark anything read.
 */
export function OversightView() {
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const [conversations, setConversations] = useState<OverseenConversation[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [listState, setListState] = useState<"loading" | "ready" | "error" | "more">("loading")
  const [listError, setListError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(t)
  }, [search])

  const loadList = useCallback(async (q: string, cursor: string | null) => {
    setListState(cursor ? "more" : "loading")
    setListError(null)
    const params = new URLSearchParams()
    if (q) params.set("q", q)
    if (cursor) params.set("cursor", cursor)
    try {
      const data = await getJson<{ conversations: OverseenConversation[]; nextCursor: string | null }>(
        `/api/chat/oversight/conversations?${params}`,
      )
      setConversations((prev) => (cursor ? [...prev, ...data.conversations] : data.conversations))
      setNextCursor(data.nextCursor)
      setListState("ready")
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Could not load conversations")
      setListState("error")
    }
  }, [])

  useEffect(() => {
    void loadList(query, null)
  }, [query, loadList])

  const selected = conversations.find((c) => c.id === selectedId) ?? null

  return (
    <div className="flex h-[calc(100dvh-8.5rem)] min-h-[480px] overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <aside
        className={`flex w-full min-w-0 flex-col border-r border-border md:w-80 lg:w-96 ${selectedId ? "hidden md:flex" : "flex"}`}
        aria-label="All conversations"
      >
        <div className="space-y-2 border-b border-border p-3">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" asChild className="size-10 shrink-0">
              <Link href="/dashboard/chat" aria-label="Back to my chats"><ArrowLeft className="size-4" aria-hidden /></Link>
            </Button>
            <h1 className="text-lg font-semibold tracking-tight">All chats</h1>
            <Badge variant="outline" className="ml-auto gap-1 text-[11px]"><Eye className="size-3" aria-hidden /> Read-only</Badge>
          </div>
          <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Every conversation you open is recorded in the audit log. Members are not notified and nothing is marked read.
          </p>
          <div className="relative">
            <Label htmlFor="oversight-search" className="sr-only">Search by person or group name</Label>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              id="oversight-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by person or group name"
              maxLength={100}
              className="h-10 pl-8 pr-8"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto"
          onScroll={(e) => {
            // Fetch the next page before the reader reaches the end of the list.
            const el = e.currentTarget
            if (nextCursor && listState === "ready" && el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD_PX) {
              void loadList(query, nextCursor)
            }
          }}
        >
          {listState === "loading" ? (
            <div className="space-y-3 p-3" aria-busy="true" aria-label="Loading conversations">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="size-11 rounded-full" />
                  <div className="flex-1 space-y-1.5"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-full" /></div>
                </div>
              ))}
            </div>
          ) : listState === "error" && conversations.length === 0 ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center" role="alert">
              <AlertCircle className="size-6 text-destructive" aria-hidden />
              <p className="text-sm">{listError}</p>
              <Button size="sm" variant="outline" onClick={() => void loadList(query, null)}>Try again</Button>
            </div>
          ) : conversations.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {query ? `No conversation has a member or name matching “${query}”.` : "Nobody has started a conversation yet."}
            </p>
          ) : (
            <>
              <ul>
                {conversations.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      aria-current={c.id === selectedId ? "true" : undefined}
                      className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                        c.id === selectedId ? "bg-accent" : "hover:bg-muted/60"
                      }`}
                    >
                      <Avatar className="size-11 shrink-0">
                        {c.avatarUrl && <AvatarImage src={c.avatarUrl} alt="" />}
                        <AvatarFallback className="bg-primary/10 font-semibold text-primary">
                          {c.type === "GROUP" ? <Users className="size-5" /> : (c.name ?? "?").charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-medium">{c.name ?? "Conversation"}</span>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{listTime(c.lastMessageAt)}</span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span className="truncate text-xs text-muted-foreground">{preview(c.lastMessage)}</span>
                          {c.type === "GROUP" && (
                            <span className="shrink-0 text-[11px] text-muted-foreground">{c.memberCount} members</span>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {listState === "error" && <p className="px-3 py-2 text-xs text-destructive" role="alert">{listError}</p>}
              {nextCursor && (
                <div className="p-3">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-10 w-full"
                    disabled={listState === "more"}
                    onClick={() => void loadList(query, nextCursor)}
                  >
                    {listState === "more" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : "Load more conversations"}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      <section className={`min-w-0 flex-1 flex-col ${selectedId ? "flex" : "hidden md:flex"}`} aria-label="Conversation">
        {selectedId ? (
          <OverseenThread key={selectedId} conversationId={selectedId} fallbackName={selected?.name ?? null} onBack={() => setSelectedId(null)} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground">
            <Eye className="size-8" aria-hidden />
            <p className="text-sm">Choose a conversation to read it.</p>
          </div>
        )}
      </section>
    </div>
  )
}

function OverseenThread({ conversationId, fallbackName, onBack }: { conversationId: string; fallbackName: string | null; onBack: () => void }) {
  const [detail, setDetail] = useState<ThreadDetail | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [state, setState] = useState<"loading" | "ready" | "error" | "older">("loading")
  const [error, setError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const load = useCallback(
    async (before: number | null) => {
      setState(before ? "older" : "loading")
      setError(null)
      const el = scrollRef.current
      const heightBefore = el?.scrollHeight ?? 0
      try {
        const data = await getJson<{ conversation: ThreadDetail; messages: ChatMessage[]; hasMore: boolean }>(
          `/api/chat/oversight/conversations/${conversationId}/messages${before ? `?before=${before}` : ""}`,
        )
        setDetail(data.conversation)
        setMessages((prev) => (before ? [...data.messages, ...prev] : data.messages))
        setHasMore(data.hasMore)
        setState("ready")
        // Keep the reader's place when older messages are prepended; start at the bottom otherwise.
        requestAnimationFrame(() => {
          const node = scrollRef.current
          if (!node) return
          node.scrollTop = before ? node.scrollHeight - heightBefore : node.scrollHeight
        })
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load messages")
        setState("error")
      }
    },
    [conversationId],
  )

  useEffect(() => {
    void load(null)
  }, [load])

  const isGroup = detail?.type === "GROUP"

  return (
    <>
      <header className="flex items-center gap-2 border-b border-border p-3">
        <Button variant="ghost" size="icon" className="size-10 md:hidden" onClick={onBack} aria-label="Back to all chats">
          <ArrowLeft className="size-4" aria-hidden />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{detail?.name ?? fallbackName ?? "Conversation"}</h2>
          {detail && (
            <p className="truncate text-xs text-muted-foreground">
              {detail.members.map((m) => m.name + (isGroup && m.role === "ADMIN" ? " (admin)" : "")).join(", ") || "No current members"}
              {detail.formerMembers.length > 0 && ` · Left: ${detail.formerMembers.map((m) => m.name).join(", ")}`}
            </p>
          )}
        </div>
        <Badge variant="outline" className="shrink-0 gap-1 text-[11px]"><Eye className="size-3" aria-hidden /> Read-only</Badge>
      </header>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto bg-muted/30 py-3"
        onScroll={(e) => {
          // Near the top: fetch older history; load() keeps the reader's place.
          if (hasMore && state === "ready" && e.currentTarget.scrollTop < SCROLL_THRESHOLD_PX) {
            void load(messages[0]?.seq ?? null)
          }
        }}
      >
        {state === "loading" ? (
          <div className="flex justify-center p-8" aria-busy="true"><Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading messages" /></div>
        ) : state === "error" && messages.length === 0 ? (
          <div className="flex flex-col items-center gap-3 p-8 text-center" role="alert">
            <AlertCircle className="size-6 text-destructive" aria-hidden />
            <p className="text-sm">{error}</p>
            <Button size="sm" variant="outline" onClick={() => void load(null)}>Try again</Button>
          </div>
        ) : messages.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">This conversation has no messages yet.</p>
        ) : (
          <>
            {hasMore && (
              <div className="flex justify-center pb-2">
                <Button variant="outline" size="sm" className="h-10" disabled={state === "older"} onClick={() => void load(messages[0]?.seq ?? null)}>
                  {state === "older" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : "Load older messages"}
                </Button>
              </div>
            )}
            {state === "error" && <p className="px-4 pb-2 text-center text-xs text-destructive" role="alert">{error}</p>}
            {messages.map((m, i) => {
              const prev = messages[i - 1]
              const startsRun = !prev || prev.type === "SYSTEM" || prev.sender?.id !== m.sender?.id
              return (
                <MessageBubble
                  key={m.id}
                  message={m}
                  mine={false}
                  // Both sides of a direct chat need names too: the reader is in neither.
                  showSender={startsRun}
                  meId={0}
                  receipt={null}
                  can={NO_ACTIONS}
                  readOnly
                  onReply={noop}
                  onEdit={noop}
                  onDelete={noop}
                  onReact={noop}
                  onForward={noop}
                  onRetry={noop}
                  onJumpTo={(id) => document.getElementById(`msg-${id}`)?.scrollIntoView({ block: "center" })}
                  onInfo={noop}
                />
              )
            })}
          </>
        )}
      </div>
      <footer className="border-t border-border px-3 py-2.5 text-center text-xs text-muted-foreground">
        You are viewing this conversation as an administrator. You can't send messages here.
      </footer>
    </>
  )
}
