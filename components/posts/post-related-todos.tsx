"use client"

import { useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { CheckCircle2, Circle, Edit, ListChecks, Lock, MoreHorizontal, Plus, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { LoadError } from "@/components/load-error"
import TodoFormDialog from "@/components/todos/todo-form-dialog"
import { PersonalTodoDialog, type PersonalTodo } from "@/components/todos/personal-todos"
import { usePermissions } from "@/hooks/use-permissions"
import { badgeVariant, PRIORITY_TONE, type Tone } from "@/lib/ui/status-tone"

/* eslint-disable @typescript-eslint/no-explicit-any -- payload from /api/posts/[id]/todos */

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? "Could not load to-dos")
  return body
}

const STATUS: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: "To do", tone: "neutral" },
  IN_PROGRESS: { label: "In progress", tone: "info" },
  DONE: { label: "Done", tone: "success" },
  BLOCKED: { label: "Blocked", tone: "danger" },
  CARRIED_OVER: { label: "Carried over", tone: "warning" },
}
const SETTABLE = ["PENDING", "IN_PROGRESS", "BLOCKED", "DONE"] as const

const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" })

/**
 * To-dos for this post, managed right here: add (to your day, or as a private reminder),
 * edit, change status, tick off and delete. Buttons appear only for what the API allows —
 * your own items always; other people's daily to-dos with "Edit/Delete team's todos".
 */
export function PostRelatedTodos({ postId }: { postId: string }) {
  const { data, error, isLoading, mutate } = useSWR(`/api/posts/${postId}/todos`, fetcher)
  const { data: session } = useSession()
  const { can } = usePermissions()
  const me = Number(session?.user?.id)
  const canEditTeam = can("todos", "update")
  const canDeleteTeam = can("todos", "delete") || canEditTeam
  const canPersonal = can("personal_todos", "read")

  const [title, setTitle] = useState("")
  const [kind, setKind] = useState<"daily" | "personal">("daily")
  const [saving, setSaving] = useState(false)
  const [editingDaily, setEditingDaily] = useState<any | null>(null)
  const [editingPersonal, setEditingPersonal] = useState<PersonalTodo | null>(null)
  const [personalOpen, setPersonalOpen] = useState(false)
  const [deleting, setDeleting] = useState<{ kind: "daily" | "personal"; item: any } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const mayEdit = (t: any) => t.userId === me || canEditTeam
  const mayDelete = (t: any) => t.userId === me || canDeleteTeam

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSaving(true)
    try {
      const res = await fetch(kind === "daily" ? "/api/todos" : "/api/personal-todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), postId }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(body.error ?? "Could not add the to-do")
      setTitle("")
      toast.success(kind === "daily" ? "Added to today’s plan" : "Private reminder added")
      mutate()
    } finally {
      setSaving(false)
    }
  }

  const patchDaily = async (t: any, body: Record<string, unknown>, done: string) => {
    setBusy(t.id)
    try {
      const res = await fetch(`/api/todos/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(out.error ?? "Could not update the to-do")
      toast.success(done)
      mutate()
    } finally {
      setBusy(null)
    }
  }
  const togglePersonal = async (t: any) => {
    setBusy(t.id)
    try {
      const res = await fetch(`/api/personal-todos/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ completed: !t.completedAt }) })
      if (!res.ok) return toast.error((await res.json().catch(() => ({}))).error ?? "Could not update")
      mutate()
    } finally {
      setBusy(null)
    }
  }
  const remove = async () => {
    if (!deleting) return
    const { kind: k, item } = deleting
    setBusy(item.id)
    try {
      const res = await fetch(k === "daily" ? `/api/todos/${item.id}` : `/api/personal-todos/${item.id}`, { method: "DELETE" })
      if (!res.ok) return toast.error((await res.json().catch(() => ({}))).error ?? "Could not delete")
      toast.success(`“${item.title}” deleted`)
      setDeleting(null)
      mutate()
    } finally {
      setBusy(null)
    }
  }

  const count = data ? data.daily.length + data.personal.length : 0
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <ListChecks className="size-4 text-muted-foreground" aria-hidden="true" /> To-dos for this post
          {count > 0 && <span className="text-muted-foreground">({count})</span>}
        </CardTitle>
        <CardDescription className="text-xs">
          From daily plans (linked to this post or its tasks){data && !data.seesTeam ? " — you see your own" : ""}. Private reminders are visible only to you.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <label htmlFor={`post-todo-${postId}`} className="sr-only">New to-do for this post</label>
          <Input id={`post-todo-${postId}`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Prepare hashtags, revise the design…" className="h-9 min-w-[200px] flex-1" maxLength={255} />
          {canPersonal && (
            <Select value={kind} onValueChange={(v) => setKind(v as "daily" | "personal")}>
              <SelectTrigger aria-label="Add to" className="h-9 w-[190px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="daily">My day (team sees)</SelectItem>
                <SelectItem value="personal">Private reminder</SelectItem>
              </SelectContent>
            </Select>
          )}
          <Button type="submit" size="sm" className="h-9 shrink-0" disabled={!title.trim()} loading={saving}>
            <Plus aria-hidden="true" /> Add
          </Button>
        </form>

        {error && !data ? (
          <LoadError what="to-dos" error={error} onRetry={() => mutate()} />
        ) : isLoading && !data ? (
          <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
        ) : count === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">No to-dos linked yet. Add one above.</p>
        ) : (
          <ul className="divide-y divide-border/60">
            {data.daily.map((t: any) => {
              const s = STATUS[t.status] ?? STATUS.PENDING
              const done = t.status === "DONE"
              const editable = mayEdit(t)
              return (
                <li key={t.id} className="flex items-center gap-2 py-2">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!editable || busy === t.id}
                    aria-label={done ? `Reopen ${t.title}` : `Mark ${t.title} done`}
                    title={editable ? undefined : "Only its owner or a team lead can change this"}
                    onClick={() => patchDaily(t, { status: done ? "PENDING" : "DONE" }, done ? "Reopened" : "Done")}
                  >
                    {done ? <CheckCircle2 className="text-emerald-600" aria-hidden="true" /> : <Circle className="text-muted-foreground" aria-hidden="true" />}
                  </Button>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${done ? "text-muted-foreground line-through" : ""}`}>{t.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {t.user?.id === me ? "You" : t.user?.name ?? "Someone"} · planned {day(t.date)}
                      {t.task && <> · via task <Link href={`/dashboard/tasks?scope=all&task=${t.task.id}`} className="hover:underline">{t.task.title}</Link></>}
                      {t.completedAt && ` · done ${day(t.completedAt)}`}
                    </span>
                  </span>
                  <Badge variant={badgeVariant(PRIORITY_TONE[t.priority] ?? "neutral")} className="hidden sm:inline-flex">{t.priority.charAt(0) + t.priority.slice(1).toLowerCase()}</Badge>
                  <Badge variant={badgeVariant(s.tone)}>{s.label}</Badge>
                  {(editable || mayDelete(t)) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${t.title}`}><MoreHorizontal aria-hidden="true" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {editable && (
                          <>
                            <DropdownMenuItem onSelect={() => setEditingDaily(t)}><Edit className="mr-2 size-4" aria-hidden="true" /> Edit</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Set status</DropdownMenuLabel>
                            {SETTABLE.filter((x) => x !== t.status).map((x) => (
                              <DropdownMenuItem key={x} onSelect={() => patchDaily(t, { status: x }, `Now ${STATUS[x].label.toLowerCase()}`)}>{STATUS[x].label}</DropdownMenuItem>
                            ))}
                          </>
                        )}
                        {mayDelete(t) && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setDeleting({ kind: "daily", item: t })}>
                              <Trash2 className="mr-2 size-4" aria-hidden="true" /> Delete
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              )
            })}
            {data.personal.map((t: any) => (
              <li key={t.id} className="flex items-center gap-2 py-2">
                <Button variant="ghost" size="icon-sm" disabled={busy === t.id} aria-label={t.completedAt ? `Reopen ${t.title}` : `Mark ${t.title} done`} onClick={() => togglePersonal(t)}>
                  {t.completedAt ? <CheckCircle2 className="text-emerald-600" aria-hidden="true" /> : <Circle className="text-muted-foreground" aria-hidden="true" />}
                </Button>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm ${t.completedAt ? "text-muted-foreground line-through" : ""}`}>{t.title}</span>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Lock className="size-3" aria-hidden="true" /> Private reminder{t.dueAt ? ` · due ${day(t.dueAt)}` : ""}
                  </span>
                </span>
                <Badge variant={t.completedAt ? "success" : "neutral"}>{t.completedAt ? "Done" : "Open"}</Badge>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${t.title}`}><MoreHorizontal aria-hidden="true" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => { setEditingPersonal(t); setPersonalOpen(true) }}><Edit className="mr-2 size-4" aria-hidden="true" /> Edit</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setDeleting({ kind: "personal", item: t })}>
                      <Trash2 className="mr-2 size-4" aria-hidden="true" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        )}
        <Link href="/dashboard/my-day" className="inline-block text-xs font-medium text-primary hover:underline">Open My Day</Link>
      </CardContent>

      <TodoFormDialog
        open={!!editingDaily}
        onOpenChange={(o) => !o && setEditingDaily(null)}
        todo={editingDaily}
        onSuccess={() => {
          setEditingDaily(null)
          mutate()
        }}
      />
      {canPersonal && (
        <PersonalTodoDialog
          open={personalOpen}
          onOpenChange={(o) => {
            setPersonalOpen(o)
            if (!o) setEditingPersonal(null)
          }}
          todo={editingPersonal}
          defaultPostId={postId}
          onSaved={() => {
            setPersonalOpen(false)
            setEditingPersonal(null)
            mutate()
          }}
        />
      )}
      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.item.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.kind === "daily" && deleting.item.userId !== me ? `This removes it from ${deleting.item.user?.name ?? "their"}’s plan. ` : ""}This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={(e) => { e.preventDefault(); remove() }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
