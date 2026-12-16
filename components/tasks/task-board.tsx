"use client"

import { jsonFetcher } from "@/lib/fetcher";
import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import useSWR from "swr"
import toast from "react-hot-toast"
import {
  AlertTriangle,
  Edit,
  Eye,
  Grid3X3,
  Kanban,
  ListTodo,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  Table as TableIcon,
  Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import TaskForm from "@/components/tasks/task-form"
import TaskDetail from "@/components/tasks/task-detail"
import { Assignees, DueDate, isOverdue, LinkedTo, PriorityBadge, ProjectChip } from "@/components/tasks/task-chrome"
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUS_ORDER,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from "@/types/task"

// Throws on non-2xx, so a failed load is an error state, not an empty list.
const fetcher = (url: string) => jsonFetcher(url);

/** Whose tasks the board is showing. */
type TaskScope = "mine" | "assignedByMe" | "all"

type ViewMode = "kanban" | "cards" | "table"

const VIEWS: { key: ViewMode; label: string; icon: typeof Kanban }[] = [
  { key: "kanban", label: "Kanban", icon: Kanban },
  { key: "cards", label: "Cards", icon: Grid3X3 },
  { key: "table", label: "Table", icon: TableIcon },
]

/**
 * The standalone Task entity in three views, matching the post pipeline's switcher.
 *
 * Kanban drag-and-drop is the native HTML5 API — no library — and a drop sends the
 * whole destination column to /api/tasks/reorder so one request settles both the moved
 * card's status and its neighbours' positions. Cards and table have nothing to drag, so
 * they change status through a Select instead.
 *
 * Every view carries the same View / Edit / Delete menu, and all three share one detail
 * dialog, one edit sheet and one delete confirmation held here.
 */
export interface TaskPerms {
  create: boolean
  update: boolean
  delete: boolean
}

/** Late work is visible from across the board, not only in its date: a coloured edge. */
const attentionEdge = (task: Task) =>
  isOverdue(task) ? "border-l-4 border-l-destructive" : task.status === "BLOCKED" ? "border-l-4 border-l-amber-500" : ""

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
/** This month and the 11 before it, for the "Done in …" filter. */
const RECENT_MONTHS = Array.from({ length: 12 }, (_, i) => {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - i)
  return { key: monthKey(d), label: i === 0 ? "this month" : d.toLocaleDateString("en-GB", { month: "short", year: "numeric" }) }
})

export default function TaskBoard({ perms }: { perms: TaskPerms }) {
  // Dragging a card changes its status, which is an update. Creating and deleting are
  // separate permissions, so a read+update role gets a working board with no New task
  // button and no delete action.
  const canManage = perms.update
  // Filters can arrive in the URL (dashboard KPIs, report drill-downs), e.g.
  // ?scope=all&projectId=…&due=overdue&status=DONE&task=<id to open>.
  const params = useSearchParams()
  const fromUrl = (k: string) => params.get(k) || null
  const [viewMode, setViewMode] = useState<ViewMode>("kanban")
  const [search, setSearch] = useState("")
  const [priority, setPriority] = useState<string>("ALL")
  /**
   * Whose tasks the board shows. Defaults to the viewer's own work — opening the board
   * on everyone's tasks buries what the person is actually responsible for.
   */
  const [scope, setScope] = useState<TaskScope>(() => {
    const v = fromUrl("scope")
    return v === "all" || v === "assignedByMe" ? v : "mine"
  })
  // One set of filters for every view, held here so switching Kanban ⇄ Cards ⇄ Table
  // keeps them. All of them are applied by the API, not in the browser.
  const [projectId, setProjectId] = useState<string>(() => fromUrl("projectId") ?? "ALL")
  const [statusFilter, setStatusFilter] = useState<string>(() => fromUrl("status") ?? "ALL")
  const [assigneeId, setAssigneeId] = useState<string>("ALL")
  /**
   * Which month's work to show, for every status: due in it, created in it (no due date),
   * or completed in it. Defaults to this month so the board doesn't pile up with every
   * task ever. Overdue work from earlier months is counted and offered separately.
   */
  const [finishedIn, setFinishedIn] = useState<string>(() => {
    const v = fromUrl("month") ?? fromUrl("finishedIn")
    return v === "ALL" || (v && /^\d{4}-\d{2}$/.test(v)) ? v : monthKey(new Date())
  })
  const [due, setDue] = useState<string>(() => {
    const v = fromUrl("due")
    return v && ["overdue", "today", "week", "none"].includes(v) ? v : "ALL"
  })
  const [page, setPage] = useState(1)
  const [dragging, setDragging] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<TaskStatus | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Task | null>(null)
  const [viewing, setViewing] = useState<Task | null>(null)
  // ?task=<id> opens that task, wherever the link came from.
  const linkedTaskId = fromUrl("task")
  useEffect(() => {
    if (!linkedTaskId) return
    let cancelled = false
    fetch(`/api/tasks/${linkedTaskId}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}))
        if (cancelled) return
        if (res.ok && body.task) setViewing(body.task)
        else toast.error(res.status === 404 ? "That task no longer exists." : body.error ?? "Couldn't open that task.")
      })
      .catch(() => !cancelled && toast.error("Couldn't open that task."))
    return () => {
      cancelled = true
    }
  }, [linkedTaskId])
  const [deleting, setDeleting] = useState<Task | null>(null)
  const [busy, setBusy] = useState(false)
  const [blockingTarget, setBlockingTarget] = useState<{
    task: Task
    type: "drop" | "select"
    destination?: string[]
  } | null>(null)
  const [blockerReason, setBlockerReason] = useState("")
  const [blockerCategory, setBlockerCategory] = useState("TECHNICAL_ISSUE")

  // Kanban shows whole columns, so it loads one large page; the list views page.
  const pageSize = viewMode === "kanban" ? 200 : 50
  const effectivePage = viewMode === "kanban" ? 1 : page
  const query = new URLSearchParams({ limit: String(pageSize), page: String(effectivePage) })
  if (priority !== "ALL") query.set("priority", priority)
  if (scope === "mine") query.set("mine", "1")
  if (scope === "assignedByMe") query.set("createdByMe", "1")
  if (search.trim()) query.set("search", search.trim())
  if (projectId !== "ALL") query.set("projectId", projectId)
  if (statusFilter !== "ALL") query.set("status", statusFilter)
  // "Assigned to me" already fixes the assignee; a specific person narrows "Everyone".
  if (assigneeId !== "ALL" && scope !== "mine") query.set("assigneeId", assigneeId)
  if (due !== "ALL") query.set("due", due)
  if (finishedIn !== "ALL") query.set("month", finishedIn)

  const { data: projectOptions } = useSWR<{ projects?: { id: string; name: string; client: string | null }[] }>(
    "/api/projects?view=options",
    fetcher,
    { revalidateOnFocus: false },
  )
  const { data: people } = useSWR<{ id: string; name: string | null; email: string }[] | { error: string }>(
    "/api/users",
    fetcher,
    { revalidateOnFocus: false },
  )
  const peopleList = Array.isArray(people) ? people : []
  /** Any filter change returns the list views to their first page. */
  const withReset =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value)
      setPage(1)
    }

  const { data, error, isLoading, mutate } = useSWR<{ tasks: Task[]; total: number; earlierOverdue?: number; error?: string }>(
    `/api/tasks?${query}`,
    fetcher,
    { keepPreviousData: true },
  )

  const tasks = data?.tasks ?? []
  const columns = useMemo(() => {
    const byStatus = new Map<TaskStatus, Task[]>(TASK_STATUS_ORDER.map((s) => [s, []]))
    for (const task of tasks) byStatus.get(task.status)?.push(task)
    return byStatus
  }, [tasks])

  const openEdit = (task: Task) => {
    setViewing(null)
    setEditing(task)
    setFormOpen(true)
  }

  const handleDrop = async (status: TaskStatus) => {
    const taskId = dragging
    setDragging(null)
    setDropTarget(null)
    if (!taskId) return

    const task = tasks.find((candidate) => candidate.id === taskId)
    if (!task || task.status === status) return

    // Dropped cards go to the top of the destination column.
    const destination = [taskId, ...(columns.get(status) ?? []).map((item) => item.id)]

    // Intercept BLOCKED status to prompt user for reason popup
    if (status === "BLOCKED") {
      setBlockingTarget({
        task,
        type: "drop",
        destination,
      })
      setBlockerReason("")
      setBlockerCategory("TECHNICAL_ISSUE")
      return
    }

    // Optimistic: move the card now so it does not visibly snap back.
    mutate(
      {
        ...(data ?? { tasks: [], total: 0 }),
        tasks: tasks.map((item) => (item.id === taskId ? { ...item, status } : item)),
      },
      false,
    )

    setBusy(true)
    try {
      const response = await fetch("/api/tasks/reorder", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, taskIds: destination }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        toast.error(body.error ?? "Could not move the task")
        return
      }
      // A silent drop leaves you unsure whether the move actually saved.
      toast.success(`Moved to ${TASK_STATUS_LABELS[status]}`)
    } catch {
      toast.error("Network error — please try again")
    } finally {
      setBusy(false)
      mutate()
    }
  }

  /** Status change outside the kanban, where there is nothing to drag. */
  const setStatus = async (task: Task, status: TaskStatus) => {
    if (task.status === status) return

    // Intercept BLOCKED status to prompt user for reason popup
    if (status === "BLOCKED") {
      setBlockingTarget({
        task,
        type: "select",
      })
      setBlockerReason("")
      setBlockerCategory("TECHNICAL_ISSUE")
      return
    }

    setBusy(true)
    mutate(
      {
        ...(data ?? { tasks: [], total: 0 }),
        tasks: tasks.map((item) => (item.id === task.id ? { ...item, status } : item)),
      },
      false,
    )
    try {
      const response = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      })
      const body = await response.json()
      if (!response.ok) {
        toast.error(body.error ?? "Could not update the task")
        return
      }
      toast.success(`Moved to ${TASK_STATUS_LABELS[status]}`)
    } catch {
      toast.error("Network error — please try again")
    } finally {
      setBusy(false)
      mutate()
    }
  }

  const confirmBlock = async () => {
    if (!blockingTarget || !blockerReason.trim()) return
    const { task, destination, type } = blockingTarget
    const reason = blockerReason.trim()
    const category = blockerCategory
    setBlockingTarget(null)

    if (type === "drop" && destination) {
      mutate(
        {
          ...(data ?? { tasks: [], total: 0 }),
          tasks: tasks.map((item) => (item.id === task.id ? { ...item, status: "BLOCKED" as TaskStatus } : item)),
        },
        false,
      )
      setBusy(true)
      try {
        const response = await fetch("/api/tasks/reorder", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "BLOCKED",
            taskIds: destination,
            blockerReason: reason,
            blockerCategory: category,
          }),
        })
        if (!response.ok) {
          const body = await response.json().catch(() => ({}))
          toast.error(body.error ?? "Could not move the task")
          return
        }
        toast.success("Task marked as Blocked")
      } catch {
        toast.error("Network error — please try again")
      } finally {
        setBusy(false)
        mutate()
      }
    } else {
      setBusy(true)
      mutate(
        {
          ...(data ?? { tasks: [], total: 0 }),
          tasks: tasks.map((item) => (item.id === task.id ? { ...item, status: "BLOCKED" as TaskStatus } : item)),
        },
        false,
      )
      try {
        const response = await fetch(`/api/tasks/${task.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "BLOCKED",
            blockerReason: reason,
            blockerCategory: category,
          }),
        })
        const body = await response.json()
        if (!response.ok) {
          toast.error(body.error ?? "Could not update the task")
          return
        }
        toast.success("Task marked as Blocked")
      } catch {
        toast.error("Network error — please try again")
      } finally {
        setBusy(false)
        mutate()
      }
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      const response = await fetch(`/api/tasks/${deleting.id}`, { method: "DELETE" })
      const body = await response.json()
      if (!response.ok) {
        toast.error(body.error ?? "Could not delete the task")
        return
      }
      toast.success(`“${deleting.title}” deleted`)
      setDeleting(null)
      setViewing(null)
      mutate()
    } catch {
      toast.error("Network error — please try again")
    } finally {
      setBusy(false)
    }
  }

  /** The same actions on every view, so none of them is the odd one out. */
  const TaskActions = ({ task }: { task: Task }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Actions for ${task.title}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => setViewing(task)}>
          <Eye className="mr-2 h-4 w-4" />
          View details
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openEdit(task)}>
          <Edit className="mr-2 h-4 w-4" />
          Edit
        </DropdownMenuItem>
        {perms.delete && (
          <DropdownMenuItem
            onSelect={() => setDeleting(task)}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const StatusSelect = ({ task }: { task: Task }) => (
    <Select
      value={task.status}
      onValueChange={(value) => setStatus(task, value as TaskStatus)}
      disabled={busy}
    >
      <SelectTrigger className="h-8 text-xs" aria-label={`Status of ${task.title}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TASK_STATUS_ORDER.map((value) => (
          <SelectItem key={value} value={value}>
            {TASK_STATUS_LABELS[value]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  if (isLoading && !data) {
    return (
      <div className="grid gap-4 lg:grid-cols-5">
        {TASK_STATUS_ORDER.map((status) => (
          <div key={status} className="space-y-3">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ))}
      </div>
    )
  }

  if (error || data?.error) {
    return (
      <Card>
        <CardContent className="p-10 text-center">
          <p className="text-sm text-destructive">{data?.error ?? "Could not load tasks."}</p>
          <Button variant="outline" className="mt-4" onClick={() => mutate()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    )
  }

  const filtersActive =
    search.trim() !== "" ||
    priority !== "ALL" ||
    projectId !== "ALL" ||
    statusFilter !== "ALL" ||
    assigneeId !== "ALL" ||
    due !== "ALL"
  const isFiltered = filtersActive || scope !== "mine"
  const clearFilters = () => {
    setSearch("")
    setPriority("ALL")
    setProjectId("ALL")
    setStatusFilter("ALL")
    setAssigneeId("ALL")
    setDue("ALL")
    setPage(1)
  }
  const total = data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search tasks"
            placeholder="Search tasks"
            value={search}
            onChange={(event) => withReset(setSearch)(event.target.value)}
            className="pl-9"
          />
        </div>

        <Select value={scope} onValueChange={(value) => withReset(setScope)(value as TaskScope)}>
          <SelectTrigger className="w-[170px]" aria-label="Whose tasks">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="mine">Assigned to me</SelectItem>
            <SelectItem value="assignedByMe">Assigned by me</SelectItem>
            <SelectItem value="all">Everyone</SelectItem>
          </SelectContent>
        </Select>

        <Select value={projectId} onValueChange={withReset(setProjectId)}>
          <SelectTrigger className="w-[190px]" aria-label="Filter by project">
            <SelectValue placeholder="All projects" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All projects</SelectItem>
            {(projectOptions?.projects ?? []).map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.name}
                {project.client ? <span className="text-muted-foreground"> · {project.client}</span> : null}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={statusFilter} onValueChange={withReset(setStatusFilter)}>
          <SelectTrigger className="w-[150px]" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Any status</SelectItem>
            {TASK_STATUS_ORDER.map((value) => (
              <SelectItem key={value} value={value}>
                {TASK_STATUS_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={priority} onValueChange={withReset(setPriority)}>
          <SelectTrigger className="w-[150px]" aria-label="Filter by priority">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Any priority</SelectItem>
            {(Object.keys(TASK_PRIORITY_LABELS) as TaskPriority[]).map((value) => (
              <SelectItem key={value} value={value}>
                {TASK_PRIORITY_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {scope !== "mine" && peopleList.length > 0 && (
          <Select value={assigneeId} onValueChange={withReset(setAssigneeId)}>
            <SelectTrigger className="w-[170px]" aria-label="Filter by assignee">
              <SelectValue placeholder="Anyone" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Anyone</SelectItem>
              {peopleList.map((person) => (
                <SelectItem key={person.id} value={String(person.id)}>
                  {person.name ?? person.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <Select value={finishedIn} onValueChange={withReset(setFinishedIn)}>
          <SelectTrigger className="w-[170px]" aria-label="Month" title="Tasks due, created (if undated) or completed in this month">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RECENT_MONTHS.map((m) => (
              <SelectItem key={m.key} value={m.key}>
                {m.label === "this month" ? "This month" : m.label}
              </SelectItem>
            ))}
            <SelectItem value="ALL">All months</SelectItem>
          </SelectContent>
        </Select>

        <Select value={due} onValueChange={withReset(setDue)}>
          <SelectTrigger className="w-[150px]" aria-label="Filter by due date">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Any due date</SelectItem>
            <SelectItem value="overdue">Overdue</SelectItem>
            <SelectItem value="today">Due today</SelectItem>
            <SelectItem value="week">Due in 7 days</SelectItem>
            <SelectItem value="none">No due date</SelectItem>
          </SelectContent>
        </Select>

        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}

        {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />}

        <div
          role="group"
          aria-label="Task view"
          className="ml-auto flex rounded-lg border border-border bg-muted p-1"
        >
          {VIEWS.map((item) => {
            const Icon = item.icon
            const isActive = viewMode === item.key
            return (
              <Button
                key={item.key}
                variant={isActive ? "default" : "ghost"}
                size="sm"
                aria-pressed={isActive}
                onClick={() => setViewMode(item.key)}
              >
                <Icon className="mr-1.5 size-4" aria-hidden="true" />
                {item.label}
              </Button>
            )
          })}
        </div>

        {perms.create && (
          <Button
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            New task
          </Button>
        )}
      </div>

      {/* A month view hides unfinished work due before it; never let that go unnoticed. */}
      {finishedIn !== "ALL" && (data?.earlierOverdue ?? 0) > 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm">
          <span className="flex items-center gap-2 text-foreground">
            <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
            {data!.earlierOverdue} overdue task{data!.earlierOverdue === 1 ? "" : "s"} from earlier months {data!.earlierOverdue === 1 ? "isn't" : "aren't"} shown in this month.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setFinishedIn("ALL")
              setDue("overdue")
              setPage(1)
            }}
          >
            Show overdue tasks
          </Button>
        </div>
      )}

      {tasks.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <ListTodo className="mx-auto h-10 w-10 text-muted-foreground/50" />
            {/*
              The board opens on "Assigned to me", so an empty result usually means
              "nothing is assigned to you" rather than "this agency has no tasks".
              Saying "No tasks yet" there, with a Create button, was simply wrong.
            */}
            <h2 className="mt-4 text-base font-medium">
              {filtersActive
                ? "No tasks match those filters"
                : scope === "mine"
                  ? "Nothing assigned to you"
                  : scope === "assignedByMe"
                    ? "You haven't assigned any tasks"
                    : "No tasks yet"}
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              {filtersActive ? (
                <>
                  Try a different project, status or date, or{" "}
                  <button type="button" onClick={clearFilters} className="font-medium text-primary underline-offset-2 hover:underline">
                    clear the filters
                  </button>
                  .
                </>
              ) : scope === "mine" ? (
                <>
                  Work assigned to you shows up here. Switch to{" "}
                  <strong className="font-medium">Everyone</strong> to see the whole board.
                </>
              ) : scope === "assignedByMe" ? (
                "Tasks you create for other people show up here."
              ) : (
                "Tasks can stand alone, or hang off a post, project or client."
              )}
            </p>
            {scope !== "all" && !filtersActive && (
              <Button variant="outline" className="mt-5" onClick={() => setScope("all")}>
                Show everyone's tasks
              </Button>
            )}
            {scope === "all" && !isFiltered && perms.create && (
              <Button
                className="mt-5"
                onClick={() => {
                  setEditing(null)
                  setFormOpen(true)
                }}
              >
                <Plus className="mr-2 h-4 w-4" />
                Create the first task
              </Button>
            )}
          </CardContent>
        </Card>
      ) : viewMode === "kanban" ? (
        // Phones/tablets: columns side by side, scrolled sideways. Desktop: five across.
        // Each column scrolls on its own so a long one never stretches the page.
        <div className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2 lg:grid lg:snap-none lg:grid-cols-5 lg:overflow-visible">
          {TASK_STATUS_ORDER.map((status) => {
            const items = columns.get(status) ?? []
            return (
              <section
                key={status}
                onDragOver={(event) => {
                  if (!canManage) return
                  event.preventDefault()
                  setDropTarget(status)
                }}
                onDragLeave={() => setDropTarget((current) => (current === status ? null : current))}
                onDrop={(event) => {
                  event.preventDefault()
                  if (canManage) handleDrop(status)
                }}
                aria-label={`${TASK_STATUS_LABELS[status]} (${items.length})`}
                className={`flex max-h-[calc(100dvh-14rem)] min-h-[16rem] w-[min(18rem,85vw)] shrink-0 snap-start flex-col rounded-xl border border-dashed p-2 transition-colors lg:w-auto lg:min-w-0 ${
                  dropTarget === status ? "border-primary bg-primary/5" : "border-border"
                }`}
              >
                <h3 className="flex shrink-0 items-center justify-between px-1 py-2 text-sm font-medium">
                  {TASK_STATUS_LABELS[status]}
                  <span className="text-xs text-muted-foreground">{items.length}</span>
                </h3>

                <div
                  className="-mr-1 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin]"
                  tabIndex={items.length > 0 ? 0 : undefined}
                  aria-label={`${TASK_STATUS_LABELS[status]} tasks`}
                >
                  {items.map((task) => (
                    <article
                      key={task.id}
                      draggable={canManage}
                      onDragStart={() => setDragging(task.id)}
                      onDragEnd={() => {
                        setDragging(null)
                        setDropTarget(null)
                      }}
                      className={`rounded-lg border border-border bg-card p-3 text-left shadow-sm transition-opacity ${attentionEdge(task)} ${
                        dragging === task.id ? "opacity-40" : ""
                      } ${canManage ? "cursor-grab active:cursor-grabbing" : ""}`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        {/* A button, not a click handler on the card, so the keyboard reaches it. */}
                        <button
                          type="button"
                          onClick={() => setViewing(task)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="text-sm font-medium leading-snug">{task.title}</span>
                        </button>
                        <TaskActions task={task} />
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <PriorityBadge priority={task.priority} />
                        {task.dueDate && <DueDate task={task} />}
                      </div>

                      {(task.project || task.post?.project) && (
                        <div className="mt-2 min-w-0">
                          <ProjectChip task={task} />
                        </div>
                      )}
                      {/* The post (or client) it hangs off, when that is more than the project. */}
                      {(task.post || (task.client && !task.project)) && (
                        <p className="mt-1 truncate">
                          <LinkedTo task={task} />
                        </p>
                      )}

                      {task.assignees.length > 0 && (
                        <div className="mt-2">
                          <Assignees task={task} compact />
                        </div>
                      )}
                    </article>
                  ))}

                  {items.length === 0 && (
                    <p className="px-1 py-6 text-center text-xs text-muted-foreground">
                      {canManage ? "Drop a task here" : "Nothing here"}
                    </p>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      ) : viewMode === "cards" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {tasks.map((task) => (
            <Card key={task.id} className={`${task.status === "DONE" ? "opacity-70" : ""} ${attentionEdge(task)}`}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setViewing(task)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span
                      className={`block text-sm font-medium leading-snug ${
                        task.status === "DONE" ? "line-through" : ""
                      }`}
                    >
                      {task.title}
                    </span>
                  </button>
                  <PriorityBadge priority={task.priority} />
                  <TaskActions task={task} />
                </div>

                {task.description && (
                  <p className="line-clamp-3 text-xs text-muted-foreground">{task.description}</p>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <ProjectChip task={task} />
                  <DueDate task={task} />
                  <LinkedTo task={task} />
                </div>

                <Assignees task={task} />
                <StatusSelect task={task} />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Task</TableHead>
                    <TableHead className="hidden sm:table-cell">Project</TableHead>
                    <TableHead className="hidden md:table-cell">Linked to</TableHead>
                    <TableHead className="hidden lg:table-cell">Assignees</TableHead>
                    <TableHead>Priority</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead className="w-[160px]">Status</TableHead>
                    <TableHead className="w-[60px] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tasks.map((task) => (
                    <TableRow key={task.id} className={`${task.status === "DONE" ? "opacity-70" : ""} ${isOverdue(task) ? "bg-destructive/[0.04]" : ""}`}>
                      <TableCell>
                        <button
                          type="button"
                          onClick={() => setViewing(task)}
                          className="text-left text-sm font-medium hover:underline"
                        >
                          <span className={task.status === "DONE" ? "line-through" : ""}>
                            {task.title}
                          </span>
                        </button>
                        <span className="mt-0.5 block md:hidden">
                          <LinkedTo task={task} />
                        </span>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        {task.project || task.post?.project ? (
                          <ProjectChip task={task} />
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <LinkedTo task={task} />
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <Assignees task={task} />
                      </TableCell>
                      <TableCell>
                        <PriorityBadge priority={task.priority} />
                      </TableCell>
                      <TableCell>
                        <DueDate task={task} />
                      </TableCell>
                      <TableCell>
                        <StatusSelect task={task} />
                      </TableCell>
                      <TableCell className="text-right">
                        <TaskActions task={task} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {tasks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground" aria-live="polite">
          <span>
            {viewMode === "kanban"
              ? total > pageSize
                ? `Showing the first ${pageSize} of ${total} tasks — narrow the filters to see the rest.`
                : `${total} task${total === 1 ? "" : "s"}`
              : `${(effectivePage - 1) * pageSize + 1}–${Math.min(effectivePage * pageSize, total)} of ${total} tasks`}
          </span>
          {viewMode !== "kanban" && pageCount > 1 && (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <span>
                Page {page} of {pageCount}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pageCount}
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      <TaskDetail
        task={viewing}
        open={!!viewing}
        onOpenChange={(open) => !open && setViewing(null)}
        onEdit={openEdit}
        onDelete={setDeleting}
        canManage={perms.update}
      />

      <TaskForm
        open={formOpen}
        onOpenChange={setFormOpen}
        task={editing}
        onSaved={() => mutate()}
        canManage={perms.update}
      />

      <AlertDialog open={Boolean(blockingTarget)} onOpenChange={(open) => !open && setBlockingTarget(null)}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Mark Task as Blocked
            </AlertDialogTitle>
            <AlertDialogDescription>
              Please specify why &ldquo;{blockingTarget?.task.title}&rdquo; is blocked and cannot proceed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Blocker Category *</Label>
              <Select value={blockerCategory} onValueChange={setBlockerCategory}>
                <SelectTrigger aria-label="Blocker Category" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TECHNICAL_ISSUE">Technical Issue</SelectItem>
                  <SelectItem value="DEPENDENCY">Dependency / Waiting on Others</SelectItem>
                  <SelectItem value="APPROVAL_PENDING">Approval Pending</SelectItem>
                  <SelectItem value="MISSING_INFORMATION">Missing Information / Brief</SelectItem>
                  <SelectItem value="RESOURCE_ISSUE">Resource / Asset Missing</SelectItem>
                  <SelectItem value="OTHER">Other Reason</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Blocker Reason / Details *</Label>
              <Textarea aria-label="Blocker Reason / Details"
                placeholder="What is stopping this task? Mention who or what is needed to unblock it..."
                value={blockerReason}
                onChange={(e) => setBlockerReason(e.target.value)}
                rows={3}
                className="text-sm"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} onClick={() => setBlockingTarget(null)}>
              Cancel
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={!blockerReason.trim() || busy}
              onClick={confirmBlock}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Confirm Blocker
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone.
              {deleting?.assignees.length
                ? ` ${deleting.assignees.map((user) => user.name ?? user.email).join(", ")} will no longer see it.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault()
                handleDelete()
              }}
              disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
