import { type NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { can, requireSession } from "@/lib/api-auth"
import { assertPostAccess, workflowErrorResponse } from "@/lib/posts/workflow"
import { statusLabel } from "@/lib/post-status"

export const dynamic = "force-dynamic"

type Category = "created" | "workflow" | "edit" | "schedule" | "publish" | "media" | "task" | "todo"
type Tone = "success" | "info" | "warning" | "danger" | "neutral"

interface Item {
  id: string
  at: Date
  category: Category
  tone: Tone
  title: string
  actor: string | null
  from?: string | null
  to?: string | null
  note?: string | null
  details?: string[]
  href?: string | null
}

const WORKFLOW: Record<string, { title: string; tone: Tone; category?: Category }> = {
  SUBMIT: { title: "Submitted for internal approval", tone: "info" },
  APPROVE: { title: "Approved", tone: "success" },
  REJECT: { title: "Rejected", tone: "danger" },
  REQUEST_CHANGES: { title: "Changes requested", tone: "warning" },
  CLIENT_APPROVE: { title: "Client approved", tone: "success" },
  CLIENT_REQUEST_CHANGES: { title: "Client requested changes", tone: "warning" },
  SCHEDULE: { title: "Scheduled for publishing", tone: "info", category: "schedule" },
  RESCHEDULE: { title: "Publish date changed", tone: "info", category: "schedule" },
  UNSCHEDULE: { title: "Unscheduled", tone: "warning", category: "schedule" },
  PUBLISH: { title: "Published", tone: "success", category: "publish" },
  CANCEL: { title: "Cancelled", tone: "neutral" },
  REOPEN: { title: "Reopened", tone: "info" },
  EDIT_INVALIDATE: { title: "Edited after approval — approval reset", tone: "warning", category: "edit" },
  CLIENT_TOGGLE: { title: "Client approval requirement changed", tone: "neutral" },
  EDIT: { title: "Edited", tone: "neutral", category: "edit" },
}

const FIELD_LABEL: Record<string, string> = {
  title: "title", caption: "caption", type: "content type", writeUp: "write-up", keyword: "keywords",
  platforms: "platforms", assets: "files", scheduledAt: "planned publish date", notes: "notes",
}

/**
 * GET /api/posts/:id/timeline — everything that happened to a post, oldest first.
 *
 * Built only from stored records: the post's creation, workflow decisions and edits
 * (PostStatusChange), planned-date changes (PostEvent), files (Asset upload times),
 * tasks on the post (TaskEvent), todos linked to it, and Instagram publishing jobs.
 * Nothing is inferred; a step with no record does not appear.
 */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  const { id: postId } = await context.params
  try {
    await assertPostAccess(auth.session, auth.userId, postId, "read")
  } catch (error) {
    return workflowErrorResponse(error)
  }
  try {
    const seeTeamTodos = await can(auth.session, "todos", "read")
    const [post, changes, events, assets, taskEvents, dailyTodos, personalTodos, job] = await Promise.all([
      prisma.post.findUnique({ where: { id: postId }, select: { createdAt: true, createdBy: { select: { name: true } } } }),
      prisma.postStatusChange.findMany({
        where: { postId },
        orderBy: { createdAt: "asc" },
        take: 500,
        select: { id: true, action: true, fromStatus: true, toStatus: true, reason: true, version: true, actorName: true, actorType: true, metadata: true, createdAt: true, actor: { select: { name: true } } },
      }),
      prisma.postEvent.findMany({ where: { postId }, orderBy: { createdAt: "asc" }, take: 500, select: { id: true, type: true, fromValue: true, toValue: true, note: true, actorName: true, createdAt: true, actor: { select: { name: true } } } }),
      prisma.asset.findMany({ where: { postId }, orderBy: { createdAt: "asc" }, take: 200, select: { id: true, filename: true, isReference: true, isEdited: true, createdAt: true, uploadedBy: { select: { name: true } } } }),
      prisma.taskEvent.findMany({
        where: { task: { postId }, type: { in: ["CREATED", "ASSIGNED", "COMPLETED", "REOPENED", "DUE_DATE_CHANGED"] } },
        orderBy: { createdAt: "asc" },
        take: 300,
        select: { id: true, type: true, fromValue: true, toValue: true, createdAt: true, actor: { select: { name: true } }, user: { select: { name: true } }, task: { select: { id: true, title: true } } },
      }),
      prisma.dailyTodo.findMany({
        where: { postId, ...(seeTeamTodos ? {} : { userId: auth.userId }) },
        select: { id: true, title: true, createdAt: true, completedAt: true, user: { select: { name: true } } },
        take: 200,
      }),
      prisma.personalTodo.findMany({ where: { postId, userId: auth.userId }, select: { id: true, title: true, createdAt: true, completedAt: true }, take: 100 }),
      prisma.instagramPublishJob.findUnique({
        where: { postId },
        select: { id: true, status: true, scheduledFor: true, createdAt: true, updatedAt: true, publishedAt: true, lastError: true, permalink: true, attempts: true },
      }),
    ])
    if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 })

    const day = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "none")
    const items: Item[] = [
      { id: "created", at: post.createdAt, category: "created", tone: "neutral", title: "Post created", actor: post.createdBy?.name ?? null },
    ]
    for (const c of changes) {
      const w = WORKFLOW[c.action] ?? { title: c.action.replace(/_/g, " ").toLowerCase(), tone: "neutral" as Tone }
      const meta = (c.metadata ?? {}) as { changes?: string[]; replacedAssets?: { filename: string }[]; addedAssets?: string[]; scheduledAt?: string }
      const details = [
        ...(meta.changes?.length ? [`Changed: ${meta.changes.map((f) => FIELD_LABEL[f] ?? f).join(", ")}`] : []),
        ...(meta.addedAssets?.length ? [`Added: ${meta.addedAssets.join(", ")}`] : []),
        ...(meta.replacedAssets?.length ? [`Removed: ${meta.replacedAssets.map((a) => a.filename).join(", ")}`] : []),
      ]
      const statusMoved = c.fromStatus !== c.toStatus
      items.push({
        id: `w-${c.id}`,
        at: c.createdAt,
        category: w.category ?? "workflow",
        tone: w.tone,
        title: w.title,
        actor: c.actor?.name ?? c.actorName ?? (c.actorType === "CLIENT" ? "Client" : c.actorType === "SYSTEM" ? "System" : null),
        from: statusMoved ? statusLabel(c.fromStatus) : null,
        to: statusMoved ? statusLabel(c.toStatus) : meta.scheduledAt ? day(meta.scheduledAt) : null,
        note: c.action === "EDIT" ? null : c.reason,
        details: details.length ? details : undefined,
      })
    }
    for (const e of events) {
      if (e.type === "PLANNED_DATE_CHANGED") {
        items.push({
          id: `e-${e.id}`, at: e.createdAt, category: "schedule", tone: "neutral", title: "Planned publish date changed",
          actor: e.actor?.name ?? e.actorName, from: day(e.fromValue), to: day(e.toValue), note: e.note,
        })
      } else {
        items.push({ id: `e-${e.id}`, at: e.createdAt, category: "edit", tone: "neutral", title: e.type.replace(/_/g, " ").toLowerCase(), actor: e.actor?.name ?? e.actorName, from: e.fromValue, to: e.toValue, note: e.note })
      }
    }
    for (const a of assets) {
      items.push({
        id: `m-${a.id}`, at: a.createdAt, category: "media", tone: "neutral",
        title: a.isEdited ? "Marked-up copy saved" : a.isReference ? "Reference file added" : "Design uploaded",
        actor: a.uploadedBy?.name ?? null, details: [a.filename === "drive.google.com" ? "Google Drive link" : a.filename],
      })
    }
    for (const t of taskEvents) {
      const href = `/dashboard/tasks?scope=all&task=${t.task.id}`
      const title =
        t.type === "CREATED" ? "Related task created" : t.type === "COMPLETED" ? "Related task completed" : t.type === "REOPENED" ? "Related task reopened"
          : t.type === "ASSIGNED" ? `Task assigned to ${t.user?.name ?? "someone"}` : "Task due date changed"
      items.push({
        id: `t-${t.id}`, at: t.createdAt, category: "task", tone: t.type === "COMPLETED" ? "success" : t.type === "REOPENED" ? "warning" : "info", title,
        actor: t.actor?.name ?? null, details: [t.task.title], href,
        ...(t.type === "DUE_DATE_CHANGED" ? { from: day(t.fromValue), to: day(t.toValue) } : {}),
      })
    }
    for (const d of [...dailyTodos.map((x) => ({ ...x, mine: false })), ...personalTodos.map((x) => ({ ...x, user: null, mine: true }))]) {
      items.push({ id: `d-${d.id}`, at: d.createdAt, category: "todo", tone: "info", title: d.mine ? "Personal to-do added" : "To-do added", actor: d.user?.name ?? null, details: [d.title] })
      if (d.completedAt) items.push({ id: `dc-${d.id}`, at: d.completedAt, category: "todo", tone: "success", title: "To-do completed", actor: d.user?.name ?? null, details: [d.title] })
    }
    if (job) {
      items.push({ id: `j-${job.id}`, at: job.createdAt, category: "publish", tone: "info", title: "Queued for Instagram", actor: null, to: day(job.scheduledFor.toISOString()) })
      if (job.publishedAt) items.push({ id: `jp-${job.id}`, at: job.publishedAt, category: "publish", tone: "success", title: "Published to Instagram", actor: null, href: job.permalink })
      if (job.status === "FAILED") items.push({ id: `jf-${job.id}`, at: job.updatedAt, category: "publish", tone: "danger", title: `Publishing failed after ${job.attempts} attempt${job.attempts === 1 ? "" : "s"}`, actor: null, note: job.lastError })
    }
    items.sort((a, b) => a.at.getTime() - b.at.getTime())
    return NextResponse.json({ items })
  } catch (error) {
    console.error("[posts/timeline] failed:", error)
    return NextResponse.json({ error: "Could not load the timeline" }, { status: 500 })
  }
}
