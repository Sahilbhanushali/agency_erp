"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import Link from "next/link"
import useSWR, { useSWRConfig } from "swr"
import toast from "react-hot-toast"
import { ChevronDown, ChevronUp, Eye, EyeOff, GripHorizontal, Link2, PictureInPicture2, Plus, StickyNote, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

export interface Note {
  id: string
  text: string
  color: string
  x: number
  y: number
  collapsed: boolean
  updatedAt: string
  task: { id: string; title: string; status: string } | null
}

const KEY = "/api/me/notes"
const NEW_NOTE_EVENT = "sticky-note:new"
const POP_OUT_EVENT = "sticky-notes:pop-out"
const FOCUS_EVENT = "sticky-note:focus"
const CHANNEL = "sticky-notes"
const WIDTH = 240
/** The app header's height: a note's top bar never goes under it. */
const TOP = 56
const COLORS: Record<string, { card: string; bar: string; dot: string; label: string }> = {
  yellow: { card: "bg-amber-50 border-amber-200 dark:bg-amber-950/80 dark:border-amber-800", bar: "bg-amber-100 dark:bg-amber-900/70", dot: "bg-amber-300", label: "Yellow" },
  pink: { card: "bg-pink-50 border-pink-200 dark:bg-pink-950/80 dark:border-pink-800", bar: "bg-pink-100 dark:bg-pink-900/70", dot: "bg-pink-300", label: "Pink" },
  blue: { card: "bg-sky-50 border-sky-200 dark:bg-sky-950/80 dark:border-sky-800", bar: "bg-sky-100 dark:bg-sky-900/70", dot: "bg-sky-300", label: "Blue" },
  green: { card: "bg-emerald-50 border-emerald-200 dark:bg-emerald-950/80 dark:border-emerald-800", bar: "bg-emerald-100 dark:bg-emerald-900/70", dot: "bg-emerald-300", label: "Green" },
  purple: { card: "bg-violet-50 border-violet-200 dark:bg-violet-950/80 dark:border-violet-800", bar: "bg-violet-100 dark:bg-violet-900/70", dot: "bg-violet-300", label: "Purple" },
}

const fetcher = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error("notes unavailable")
  return (await res.json()) as { notes: Note[] }
}

/** Open a new sticky note from anywhere — the header, a task, a post. */
export function newStickyNote(detail: { taskId?: string; text?: string } = {}) {
  window.dispatchEvent(new CustomEvent(NEW_NOTE_EVENT, { detail }))
}

/** Tell other open tabs to reload notes, so a note moved here moves there too. */
function broadcast() {
  try {
    const ch = new BroadcastChannel(CHANNEL)
    ch.postMessage("changed")
    ch.close()
  } catch {
    /* old browser: the other tab catches up on focus */
  }
}

const hiddenKey = (userId: number) => `sticky-notes:hidden:${userId}`
const clamp = (v: number, max: number) => Math.max(0, Math.min(v, Math.max(0, max)))

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}
async function api(path: string, method: string, body?: unknown) {
  const res = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(json.error ?? "Could not save the note", res.status)
  return json
}

type NotesData = { notes: Note[] }
type NotePatch = Partial<Pick<Note, "text" | "color" | "x" | "y" | "collapsed">>

/** Creates still on their way to the server: later changes to that note wait for them. */
const creating = new Map<string, Promise<unknown>>()
const afterCreate = (id: string) => creating.get(id) ?? Promise.resolve()
const newId = () => {
  const raw = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random()}`
  return `n${raw.replace(/[^a-z0-9]/gi, "").toLowerCase()}`.slice(0, 32).padEnd(24, "0")
}
const focusNote = (id: string) => window.dispatchEvent(new CustomEvent(FOCUS_EVENT, { detail: id }))

/**
 * Every change to a note shows on screen at once and is saved in the background; if the
 * server refuses, the change is rolled back and the person is told. Without this, each
 * click waited a full round trip, so New looked like it did nothing (and got clicked
 * again) and a deleted note lingered as if Delete had failed.
 */
function useNoteActions() {
  const { mutate } = useSWRConfig()
  return useMemo(() => {
    const change = async (optimistic: (notes: Note[]) => Note[], request: () => Promise<unknown>, failure: string, revalidate = false) => {
      try {
        await mutate<NotesData>(KEY, async () => {
          await request()
          return undefined
        }, { optimisticData: (cur) => ({ notes: optimistic(cur?.notes ?? []) }), rollbackOnError: true, populateCache: false, revalidate })
        broadcast()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : failure)
        void mutate(KEY) // resync with what the server really has
      }
    }
    return {
      create(note: Note, taskId: string | null) {
        const request = api(KEY, "POST", { id: note.id, text: note.text, color: note.color, x: note.x, y: note.y, taskId })
        creating.set(note.id, request)
        void request.catch(() => undefined).finally(() => creating.delete(note.id))
        // Revalidate after a create so a linked task's real title replaces the placeholder.
        return change((notes) => [...notes, note], () => request, "Could not add the note", true)
      },
      update(id: string, patch: NotePatch) {
        return change(
          (notes) => notes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
          async () => {
            await afterCreate(id)
            await api(`${KEY}/${id}`, "PATCH", patch)
          },
          "Could not save the note",
        )
      },
      remove(id: string) {
        return change(
          (notes) => notes.filter((n) => n.id !== id),
          async () => {
            await afterCreate(id)
            try {
              await api(`${KEY}/${id}`, "DELETE")
            } catch (e) {
              // Already gone (deleted in another tab): that is what was wanted.
              if (!(e instanceof ApiError && e.status === 404)) throw e
            }
          },
          "Could not delete the note",
        )
      },
    }
  }, [mutate])
}

/**
 * Text editing shared by both note views: saves 600 ms after typing stops (or on blur),
 * follows edits made elsewhere, and never saves into a note that has just been deleted.
 */
function useNoteText(note: Note, save: (text: string) => void) {
  const [text, setText] = useState(note.text)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gone = useRef(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!timer.current) setText(note.text)
  }, [note.text])
  useEffect(() => {
    const onFocus = (e: Event) => {
      if ((e as CustomEvent<string>).detail === note.id) ref.current?.focus()
    }
    window.addEventListener(FOCUS_EVENT, onFocus)
    return () => {
      window.removeEventListener(FOCUS_EVENT, onFocus)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [note.id])
  const flush = (v: string) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (!gone.current && v !== note.text) save(v)
  }
  return {
    ref,
    text,
    onChange: (v: string) => {
      setText(v)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => flush(v), 600)
    },
    onBlur: () => timer.current && flush(text),
    /** Call before deleting: drops any unsaved typing instead of saving it to a dead note. */
    discard: () => {
      gone.current = true
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    },
  }
}

/**
 * Personal sticky notes that float over every dashboard page. Dragged by their top bar
 * (or moved with the arrow keys there); position, text and colour are saved to the
 * account, so they follow the person across pages, browser tabs and devices.
 */
export function StickyNotesLayer({ userId }: { userId: number }) {
  const { data, mutate } = useSWR(KEY, fetcher, { revalidateOnFocus: true })
  const [hidden, setHidden] = useState(false)
  const [pip, setPip] = useState<{ win: Window; root: HTMLElement } | null>(null)

  // Pop the notes out into a small window that stays on top of other tabs and apps.
  useEffect(() => {
    const onPopOut = () => {
      if (pip) {
        pip.win.focus()
        return
      }
      void openNotesWindow().then((opened) => {
        if (!opened) return toast.error("Your browser blocked the notes window — allow pop-ups for this site.")
        opened.win.addEventListener("pagehide", () => setPip(null), { once: true })
        setPip(opened)
      })
    }
    window.addEventListener(POP_OUT_EVENT, onPopOut)
    return () => window.removeEventListener(POP_OUT_EVENT, onPopOut)
  }, [pip])
  // Closing the app tab closes the window with it (the browser does this for picture-in-picture).
  useEffect(() => () => pip?.win.close(), [pip])

  useEffect(() => {
    setHidden(localStorage.getItem(hiddenKey(userId)) === "1")
    const onHidden = (e: Event) => setHidden((e as CustomEvent<boolean>).detail)
    window.addEventListener("sticky-notes:hidden", onHidden)
    let ch: BroadcastChannel | null = null
    try {
      ch = new BroadcastChannel(CHANNEL)
      ch.onmessage = () => void mutate()
    } catch {
      /* no BroadcastChannel */
    }
    return () => {
      window.removeEventListener("sticky-notes:hidden", onHidden)
      ch?.close()
    }
  }, [userId, mutate])

  const actions = useNoteActions()
  const create = useCallback(
    (detail: { taskId?: string; text?: string }) => {
      if (hidden) {
        localStorage.removeItem(hiddenKey(userId))
        window.dispatchEvent(new CustomEvent("sticky-notes:hidden", { detail: false }))
      }
      const notes = data?.notes ?? []
      // A blank, unlinked note is already open: use it rather than stacking empty ones.
      const blank = !detail.text && !detail.taskId ? notes.find((n) => !n.text.trim() && !n.task) : undefined
      if (blank) {
        if (blank.collapsed) void actions.update(blank.id, { collapsed: false })
        setTimeout(() => focusNote(blank.id), 50)
        return
      }
      if (notes.length >= 30) return toast.error("You have 30 notes — delete one to add another")
      // Cascade new notes so they don't land exactly on top of each other.
      const count = notes.length
      const note: Note = {
        id: newId(),
        text: detail.text ?? "",
        color: "yellow",
        x: clamp(window.innerWidth - WIDTH - 32 - (count % 5) * 24, window.innerWidth - WIDTH),
        y: Math.max(TOP + 32, clamp(88 + (count % 5) * 28, window.innerHeight - 120)),
        collapsed: false,
        updatedAt: new Date().toISOString(),
        task: detail.taskId ? { id: detail.taskId, title: "Linked task…", status: "TODO" } : null,
      }
      void actions.create(note, detail.taskId ?? null)
      setTimeout(() => focusNote(note.id), 50)
    },
    [actions, data, hidden, userId],
  )

  useEffect(() => {
    const onNew = (e: Event) => void create((e as CustomEvent<{ taskId?: string; text?: string }>).detail ?? {})
    window.addEventListener(NEW_NOTE_EVENT, onNew)
    return () => window.removeEventListener(NEW_NOTE_EVENT, onNew)
  }, [create])

  if (pip) return createPortal(<PoppedOutNotes notes={data?.notes ?? []} onNew={() => create({})} />, pip.root)
  if (hidden || !data?.notes.length) return null
  return (
    <div aria-label="Sticky notes" role="region">
      {data.notes.map((note) => (
        <NoteCard key={note.id} note={note} />
      ))}
    </div>
  )
}

function NoteCard({ note }: { note: Note }) {
  const actions = useNoteActions()
  const [pos, setPos] = useState({ x: note.x, y: note.y })
  const [confirming, setConfirming] = useState(false)
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const c = COLORS[note.color] ?? COLORS.yellow
  const t = useNoteText(note, (text) => void actions.update(note.id, { text }))
  const text = t.text

  // Keep the note on screen when the window is smaller than where it was left.
  const fit = useCallback((p: { x: number; y: number }) => {
    const h = ref.current?.offsetHeight ?? 40
    return { x: clamp(p.x, window.innerWidth - WIDTH), y: Math.max(TOP, clamp(p.y, window.innerHeight - Math.min(h, 48))) }
  }, [])
  // Follow moves made in another tab (unless dragging here), kept on screen and below the header.
  useEffect(() => {
    if (!drag.current) setPos(fit({ x: note.x, y: note.y }))
  }, [note.x, note.y, fit])
  useEffect(() => {
    const onResize = () => setPos((p) => fit(p))
    onResize()
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [fit])

  const patch = (body: NotePatch) => actions.update(note.id, body)
  const savePos = (p: { x: number; y: number }) => void patch({ x: Math.round(p.x), y: Math.round(p.y) })

  const onPointerDown = (e: React.PointerEvent) => {
    // The whole note is a handle, except where you type or click.
    if ((e.target as HTMLElement).closest("button,a,textarea,input,[role=menu]")) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return
    drag.current.moved = true
    setPos(fit({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }))
  }
  const onPointerUp = () => {
    if (drag.current?.moved) savePos(pos)
    drag.current = null
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    const next = fit({ x: pos.x + d[0], y: pos.y + d[1] })
    setPos(next)
    savePos(next)
  }

  const remove = () => {
    t.discard()
    void actions.remove(note.id)
  }

  const title = note.task?.title ?? (text.split("\n")[0].slice(0, 40) || "Note")
  return (
    <div
      ref={ref}
      // Above the app header (z-40) and the reminders, below the sidebar, menus and dialogs (z-50).
      className={cn("fixed z-[45] flex cursor-grab touch-none flex-col overflow-hidden rounded-lg border shadow-lg active:cursor-grabbing", c.card)}
      style={{ left: pos.x, top: pos.y, width: WIDTH }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        className={cn("flex h-9 shrink-0 select-none items-center gap-1 pl-1.5 pr-1", c.bar)}
      >
        <span
          tabIndex={0}
          role="button"
          aria-label={`Move note “${title}” (arrow keys)`}
          onKeyDown={onKeyDown}
          className="grid size-7 place-items-center rounded text-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <GripHorizontal className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground/80">{note.collapsed ? title : note.task ? "Task note" : ""}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="grid size-7 place-items-center rounded hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10" aria-label="Note colour">
              <span className={cn("size-3.5 rounded-full border border-black/10", c.dot)} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-0">
            {Object.entries(COLORS).map(([key, v]) => (
              <DropdownMenuItem key={key} onSelect={() => void patch({ color: key })} className="gap-2 text-xs">
                <span className={cn("size-3.5 rounded-full border border-black/10", v.dot)} aria-hidden="true" /> {v.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          onClick={() => void patch({ collapsed: !note.collapsed })}
          className="grid size-7 place-items-center rounded hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10"
          aria-label={note.collapsed ? "Expand note" : "Fold note"}
        >
          {note.collapsed ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronUp className="size-4" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => (text.trim() ? setConfirming(true) : remove())}
          className="grid size-7 place-items-center rounded hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10"
          aria-label="Delete note"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {!note.collapsed && (
        <div className="flex flex-col gap-1.5 p-2">
          {note.task && (
            <Link href={`/dashboard/tasks?task=${note.task.id}`} className="inline-flex min-w-0 items-center gap-1 rounded bg-black/5 px-1.5 py-1 text-xs font-medium hover:underline dark:bg-white/10">
              <Link2 className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{note.task.title}</span>
              {note.task.status === "DONE" && <span className="ml-auto shrink-0 text-[10px] text-emerald-700 dark:text-emerald-400">Done</span>}
            </Link>
          )}
          <textarea
            ref={t.ref}
            value={text}
            onChange={(e) => t.onChange(e.target.value)}
            onBlur={t.onBlur}
            maxLength={2000}
            rows={5}
            placeholder="Write a note…"
            aria-label={`Note text${note.task ? ` for ${note.task.title}` : ""}`}
            className="w-full cursor-text touch-auto resize-y rounded bg-transparent p-1 text-sm leading-relaxed text-foreground placeholder:text-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {confirming && (
            <div role="alertdialog" aria-label="Delete this note?" className="flex items-center gap-1.5 rounded bg-black/5 p-1.5 text-xs dark:bg-white/10">
              <span className="flex-1">Delete this note?</span>
              <button type="button" onClick={() => setConfirming(false)} className="min-h-7 rounded px-2 hover:bg-black/5 dark:hover:bg-white/10">Keep</button>
              <button type="button" onClick={remove} className="inline-flex min-h-7 items-center gap-1 rounded bg-red-600 px-2 font-medium text-white hover:bg-red-700">
                <Trash2 className="size-3" aria-hidden="true" /> Delete
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Opens a separate window for the notes and copies this page's styles into it.
 * Chrome, Edge and Brave (desktop) give an always-on-top picture-in-picture window that
 * floats over other tabs and apps; elsewhere it is an ordinary small pop-up window.
 * Must be called straight from a click (browsers require it).
 */
async function openNotesWindow(): Promise<{ win: Window; root: HTMLElement } | null> {
  const dpip = (window as unknown as { documentPictureInPicture?: { requestWindow(o: { width: number; height: number }): Promise<Window> } }).documentPictureInPicture
  let win: Window | null = null
  try {
    win = dpip ? await dpip.requestWindow({ width: 320, height: 520 }) : window.open("", "sticky-notes", "popup,width=340,height=560")
  } catch {
    win = window.open("", "sticky-notes", "popup,width=340,height=560")
  }
  if (!win) return null
  const doc = win.document
  doc.title = "My notes · itsmeDezino"
  doc.head.querySelectorAll("style,link[rel=stylesheet]").forEach((n) => n.remove())
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const style = doc.createElement("style")
      style.textContent = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n")
      doc.head.appendChild(style)
    } catch {
      if (sheet.href) {
        const link = doc.createElement("link")
        link.rel = "stylesheet"
        link.href = sheet.href
        doc.head.appendChild(link)
      }
    }
  }
  // Theme (dark mode) and fonts live on <html>/<body> classes.
  doc.documentElement.className = document.documentElement.className
  doc.documentElement.style.colorScheme = document.documentElement.style.colorScheme
  doc.body.className = `${document.body.className} bg-background text-foreground`
  doc.body.style.margin = "0"
  doc.body.replaceChildren()
  const root = doc.createElement("div")
  doc.body.appendChild(root)
  return { win, root }
}

/** The notes as a simple list, for the popped-out window (the window itself is what moves). */
function PoppedOutNotes({ notes, onNew }: { notes: Note[]; onNew: () => void }) {
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-2 border-b border-border px-3 py-2">
        <StickyNote className="size-4 text-amber-500" aria-hidden="true" />
        <h1 className="flex-1 text-sm font-semibold">My notes</h1>
        <button type="button" onClick={onNew} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Plus className="size-3.5" aria-hidden="true" /> New
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
        {notes.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">No notes yet. Click New to jot something down — it stays on top while you work in other tabs.</p>
        ) : (
          notes.map((n) => <PoppedOutNote key={n.id} note={n} />)
        )}
      </div>
    </div>
  )
}

function PoppedOutNote({ note }: { note: Note }) {
  const router = useRouter()
  const actions = useNoteActions()
  const [confirming, setConfirming] = useState(false)
  const c = COLORS[note.color] ?? COLORS.yellow
  const t = useNoteText(note, (text) => void actions.update(note.id, { text }))
  const text = t.text
  const patch = (body: NotePatch) => void actions.update(note.id, body)
  const remove = () => {
    t.discard()
    void actions.remove(note.id)
  }
  return (
    <article className={cn("rounded-lg border p-2", c.card)}>
      <div className="mb-1 flex items-center gap-1">
        {Object.entries(COLORS).map(([key, v]) => (
          <button
            key={key}
            type="button"
            onClick={() => void patch({ color: key })}
            className={cn("size-5 rounded-full border border-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", v.dot, note.color === key && "ring-2 ring-foreground/40")}
            aria-label={`${v.label} note`}
            aria-pressed={note.color === key}
          />
        ))}
        <button type="button" onClick={() => (text.trim() ? setConfirming(true) : remove())} className="ml-auto grid size-7 place-items-center rounded hover:bg-black/5 dark:hover:bg-white/10" aria-label="Delete note">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {note.task && (
        <button
          type="button"
          onClick={() => {
            router.push(`/dashboard/tasks?task=${note.task!.id}`)
            window.focus()
          }}
          className="mb-1 flex w-full min-w-0 items-center gap-1 rounded bg-black/5 px-1.5 py-1 text-left text-xs font-medium hover:underline dark:bg-white/10"
        >
          <Link2 className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{note.task.title}</span>
        </button>
      )}
      <textarea
        ref={t.ref}
        value={text}
        onChange={(e) => t.onChange(e.target.value)}
        onBlur={t.onBlur}
        rows={4}
        maxLength={2000}
        placeholder="Write a note…"
        aria-label="Note text"
        className="w-full resize-y rounded bg-transparent p-1 text-sm leading-relaxed placeholder:text-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {confirming && (
        <div role="alertdialog" aria-label="Delete this note?" className="flex items-center gap-1.5 rounded bg-black/5 p-1.5 text-xs dark:bg-white/10">
          <span className="flex-1">Delete this note?</span>
          <button type="button" onClick={() => setConfirming(false)} className="min-h-7 rounded px-2 hover:bg-black/5">Keep</button>
          <button type="button" onClick={remove} className="inline-flex min-h-7 items-center gap-1 rounded bg-red-600 px-2 font-medium text-white hover:bg-red-700">
            <Trash2 className="size-3" aria-hidden="true" /> Delete
          </button>
        </div>
      )}
    </article>
  )
}

/** Header button: add a note, pop the notes out, or hide/show them. */
export function StickyNotesButton({ userId }: { userId: number }) {
  const { data } = useSWR(KEY, fetcher)
  const [hidden, setHidden] = useState(false)
  useEffect(() => setHidden(localStorage.getItem(hiddenKey(userId)) === "1"), [userId])
  const count = data?.notes.length ?? 0
  const toggle = () => {
    const next = !hidden
    setHidden(next)
    if (next) localStorage.setItem(hiddenKey(userId), "1")
    else localStorage.removeItem(hiddenKey(userId))
    window.dispatchEvent(new CustomEvent("sticky-notes:hidden", { detail: next }))
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative text-muted-foreground hover:text-foreground" aria-label={`Sticky notes${count ? ` (${count})` : ""}`}>
          <StickyNote className="size-4" aria-hidden="true" />
          {count > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-amber-400 px-1 text-[10px] font-semibold leading-4 text-amber-950">{count}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => newStickyNote()} className="gap-2">
          <Plus className="size-4" aria-hidden="true" /> New sticky note
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event(POP_OUT_EVENT))} className="gap-2">
          <PictureInPicture2 className="size-4" aria-hidden="true" />
          <span>
            Pop out notes
            <span className="block text-xs text-muted-foreground">Stays on top of other tabs and apps</span>
          </span>
        </DropdownMenuItem>
        {count > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={toggle} className="gap-2">
              {hidden ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
              {hidden ? `Show ${count} note${count === 1 ? "" : "s"}` : "Hide notes"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
