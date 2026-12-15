import { Prisma } from "@prisma/client"
import { dayBounds } from "@/lib/tasks/due"
import type { Session } from "next-auth"
import { prisma } from "@/lib/prisma"
import { can, contentScope, isClientContact } from "@/lib/api-auth"
import { stageOf, STAGE_LABELS, type WorkflowStage, type WorkflowStatus } from "@/lib/posts/workflow-rules"
import { projectCompanyName, projectLogo } from "@/lib/client-company"

/**
 * The dashboard: one scope, one optional project, and every widget derived from both.
 *
 *   company — every project (dashboard:read_all; or posts:create, which is who already saw
 *             every client's content before these permissions existed)
 *   team    — projects the person manages or is assigned to (dashboard:read_team). There is
 *             no team model in the schema; a project's manager and members are the team.
 *   own     — the person's own tasks and posts, and the projects they work on
 *   client  — a client contact: their client's projects and posts, no internal tasks
 *
 * The selected project narrows every widget the same way, and must be one the caller can
 * see (403 otherwise). Counts come from the database (count/groupBy/aggregate SQL), never
 * from lists filtered in the browser.
 */
export type DashScope = "company" | "team" | "own" | "client"

export class DashboardAccessError extends Error {}

const DAY = 86_400_000

export async function dashboardScope(session: Session): Promise<DashScope> {
  if (await isClientContact(session)) return "client"
  const [all, team, planner] = await Promise.all([
    can(session, "dashboard", "read_all"),
    can(session, "dashboard", "read_team"),
    contentScope(session),
  ])
  if (all || planner === "all") return "company"
  return team ? "team" : "own"
}

function visibleProjectWhere(scope: DashScope, userId: number, email: string): Prisma.ProjectWhereInput {
  switch (scope) {
    case "company":
      return {}
    case "client":
      return { client: { email } }
    case "team":
      return { OR: [{ managerId: userId }, { assignedUsers: { some: { id: userId } } }] }
    case "own":
      return {
        OR: [
          { managerId: userId },
          { assignedUsers: { some: { id: userId } } },
          { tasks: { some: { assignees: { some: { id: userId } } } } },
          { posts: { some: { OR: [{ assignedToId: userId }, { assignedUsers: { some: { id: userId } } }] } } },
        ],
      }
  }
}

export interface DashboardInput {
  session: Session
  userId: number
  projectId: string | null
  now?: Date
}

export async function buildDashboard({ session, userId, projectId, now = new Date() }: DashboardInput) {
  const email = session.user?.email ?? ""
  const scope = await dashboardScope(session)
  const [canTasks, canPosts, canClients, canUsers, canApprove] = await Promise.all([
    can(session, "tasks", "read"),
    can(session, "posts", "read"),
    can(session, "clients", "read"),
    can(session, "users", "read"),
    can(session, "posts", "approve"),
  ])
  const showTasks = canTasks && scope !== "client"
  const showPosts = canPosts || scope === "client"

  const projectWhere = visibleProjectWhere(scope, userId, email)
  if (projectId) {
    const allowed = await prisma.project.count({ where: { AND: [projectWhere, { id: projectId }] } })
    if (!allowed) throw new DashboardAccessError("You don't have access to this project.")
  }

  // Ids of the projects in scope, for team scope filtering of tasks and posts.
  const scopedProjects =
    scope === "team" ? (await prisma.project.findMany({ where: projectWhere, select: { id: true } })).map((p) => p.id) : []

  const taskScope: Prisma.TaskWhereInput =
    scope === "company"
      ? {}
      : scope === "team"
        ? { OR: [{ projectId: { in: scopedProjects } }, { post: { projectId: { in: scopedProjects } } }, { assignees: { some: { id: userId } } }] }
        : { assignees: { some: { id: userId } } }
  const taskWhere: Prisma.TaskWhereInput = {
    AND: [taskScope, projectId ? { OR: [{ projectId }, { post: { projectId } }] } : {}],
  }

  const postScope: Prisma.PostWhereInput =
    scope === "company"
      ? {}
      : scope === "client"
        ? { project: { client: { email } } }
        : scope === "team"
          ? { projectId: { in: scopedProjects } }
          : { OR: [{ assignedToId: userId }, { assignedUsers: { some: { id: userId } } }] }
  const postWhere: Prisma.PostWhereInput = { AND: [postScope, projectId ? { projectId } : {}] }

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const endOfToday = new Date(startOfToday.getTime() + DAY)
  const endOfWeek = new Date(startOfToday.getTime() + 7 * DAY)
  const open: Prisma.TaskWhereInput = { status: { notIn: ["DONE", "CANCELLED"] } }

  const [projects, taskStatus, overdue, dueToday, dueWeek, postStatus, upcomingTasks, upcomingPosts, pendingApprovals, business] =
    await Promise.all([
      projectCards(projectWhere, now),
      showTasks ? prisma.task.groupBy({ by: ["status"], where: taskWhere, _count: true }) : null,
      showTasks ? prisma.task.count({ where: { AND: [taskWhere, open, { dueDate: { lt: startOfToday } }] } }) : null,
      showTasks ? prisma.task.count({ where: { AND: [taskWhere, open, { dueDate: { gte: startOfToday, lt: endOfToday } }] } }) : null,
      showTasks ? prisma.task.count({ where: { AND: [taskWhere, open, { dueDate: { gte: startOfToday, lt: endOfWeek } }] } }) : null,
      showPosts
        ? prisma.post.groupBy({ by: ["status", "requiresClientApproval"], where: postWhere, _count: true })
        : null,
      showTasks
        ? prisma.task.findMany({
            where: { AND: [taskWhere, open, { dueDate: { not: null, lt: new Date(startOfToday.getTime() + 14 * DAY) } }] },
            orderBy: { dueDate: "asc" },
            take: 8,
            select: {
              id: true, title: true, status: true, priority: true, dueDate: true,
              assignees: { select: { id: true, name: true, avatar: true }, take: 3 },
              project: { select: { id: true, name: true } },
              post: { select: { id: true, title: true, project: { select: { id: true, name: true } } } },
            },
          })
        : null,
      showPosts
        ? prisma.post.findMany({
            where: { AND: [postWhere, { scheduledAt: { gte: startOfToday }, status: { notIn: ["CANCELLED", "POSTED"] } }] },
            orderBy: { scheduledAt: "asc" },
            take: 8,
            select: {
              id: true, title: true, type: true, status: true, requiresClientApproval: true, scheduledAt: true,
              project: { select: { id: true, name: true } },
              platforms: { select: { platform: true } },
            },
          })
        : null,
      canApprove && scope !== "client"
        ? prisma.post.findMany({
            where: { AND: [postWhere, { status: { in: ["SUBMITTED", "RESUBMITTED"] } }] },
            orderBy: { updatedAt: "asc" },
            take: 6,
            select: { id: true, title: true, status: true, updatedAt: true, project: { select: { id: true, name: true } } },
          })
        : null,
      scope === "company" && !projectId ? businessOverview(canClients, canUsers) : null,
    ])

  const counts = Object.fromEntries((taskStatus ?? []).map((t) => [t.status, t._count])) as Record<string, number>
  const stages: Record<WorkflowStage, number> = {
    DRAFT: 0, PENDING_APPROVAL: 0, CHANGES_REQUESTED: 0, REJECTED: 0, PENDING_CLIENT: 0,
    READY_TO_SCHEDULE: 0, SCHEDULED: 0, PUBLISHED: 0, CANCELLED: 0,
  }
  for (const g of postStatus ?? []) stages[stageOf({ status: g.status as WorkflowStatus, requiresClientApproval: g.requiresClientApproval })] += g._count
  const postsTotal = Object.entries(stages).reduce((a, [k, v]) => (k === "CANCELLED" ? a : a + v), 0)
  const tasksTotal = (counts.TODO ?? 0) + (counts.IN_PROGRESS ?? 0) + (counts.BLOCKED ?? 0) + (counts.DONE ?? 0)

  const showTeam = (scope === "company" || scope === "team") && showTasks
  const [workload, activity] = await Promise.all([
    showTeam ? teamWorkload(scope, scopedProjects, projectId, now) : null,
    recentActivity({ scope, userId, email, projectId, scopedProjects, showTasks, showPosts }),
  ])

  return {
    scope,
    generatedAt: now.toISOString(),
    selectedProject: projectId ? projects.find((p) => p.id === projectId) ?? null : null,
    projects,
    business,
    tasks: showTasks
      ? {
          total: tasksTotal,
          done: counts.DONE ?? 0,
          inProgress: counts.IN_PROGRESS ?? 0,
          todo: counts.TODO ?? 0,
          blocked: counts.BLOCKED ?? 0,
          cancelled: counts.CANCELLED ?? 0,
          overdue: overdue ?? 0,
          dueToday: dueToday ?? 0,
          dueThisWeek: dueWeek ?? 0,
          completionRate: tasksTotal ? Math.round(((counts.DONE ?? 0) / tasksTotal) * 1000) / 10 : null,
        }
      : null,
    posts: showPosts
      ? {
          total: postsTotal,
          stages: (Object.keys(stages) as WorkflowStage[]).map((s) => ({ stage: s, label: STAGE_LABELS[s], count: stages[s] })),
        }
      : null,
    upcomingTasks: upcomingTasks?.map((t) => ({ ...t, project: t.project ?? t.post?.project ?? null })) ?? null,
    upcomingPosts:
      upcomingPosts?.map((p) => ({
        ...p,
        stage: stageOf({ status: p.status as WorkflowStatus, requiresClientApproval: p.requiresClientApproval }),
      })) ?? null,
    pendingApprovals,
    workload,
    activity,
  }
}

/** Carousel cards: every visible project with real progress from its tasks and posts. */
async function projectCards(where: Prisma.ProjectWhereInput, now: Date) {
  const projects = await prisma.project.findMany({
    where,
    orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
    take: 60,
    select: {
      id: true, name: true, image: true, isActive: true, startDate: true, endDate: true,
      client: { select: { name: true, company: true, avatar: true } },
      clientCompany: { select: { name: true, logo: true } },
      manager: { select: { id: true, name: true, avatar: true } },
      assignedUsers: { select: { id: true, name: true, avatar: true }, take: 5 },
      _count: { select: { assignedUsers: true } },
    },
  })
  if (!projects.length) return []
  const ids = projects.map((p) => p.id)
  // Tasks belong to a project directly or through their post (older tasks have only a postId).
  const [taskRows, postRows] = await Promise.all([
    prisma.$queryRaw<{ pid: string; total: bigint; done: bigint; overdue: bigint }[]>(Prisma.sql`
      SELECT COALESCE(t.projectId, p.projectId) AS pid,
             COUNT(*) AS total,
             SUM(t.status = 'DONE') AS done,
             SUM(t.status <> 'DONE' AND t.dueDate < ${dayBounds(now).startOfToday}) AS overdue
      FROM tasks t LEFT JOIN posts p ON p.id = t.postId
      WHERE t.status <> 'CANCELLED' AND COALESCE(t.projectId, p.projectId) IN (${Prisma.join(ids)})
      GROUP BY pid`),
    prisma.$queryRaw<{ pid: string; total: bigint; published: bigint; pendingApproval: bigint; pendingClient: bigint }[]>(Prisma.sql`
      SELECT projectId AS pid,
             COUNT(*) AS total,
             SUM(status = 'POSTED') AS published,
             SUM(status IN ('SUBMITTED', 'RESUBMITTED')) AS pendingApproval,
             SUM(status = 'APPROVED' AND requiresClientApproval = 1) AS pendingClient
      FROM posts
      WHERE status <> 'CANCELLED' AND projectId IN (${Prisma.join(ids)})
      GROUP BY projectId`),
  ])
  const n = (v: bigint | number | null | undefined) => Number(v ?? 0)
  const tasks = new Map(taskRows.map((r) => [r.pid, r]))
  const posts = new Map(postRows.map((r) => [r.pid, r]))
  return projects.map((p) => {
    const t = tasks.get(p.id), po = posts.get(p.id)
    const work = n(t?.total) + n(po?.total)
    const finished = n(t?.done) + n(po?.published)
    const progress = work ? Math.round((finished / work) * 100) : null
    const daysLeft = p.endDate ? Math.ceil((p.endDate.getTime() - now.getTime()) / DAY) : null
    const health = !p.isActive
      ? "inactive"
      : n(t?.overdue) > 0 || (daysLeft !== null && daysLeft < 0 && (progress ?? 0) < 100)
        ? "attention"
        : daysLeft !== null && daysLeft <= 7
          ? "due_soon"
          : "on_track"
    return {
      id: p.id,
      name: p.name,
      image: p.image,
      isActive: p.isActive,
      startDate: p.startDate,
      endDate: p.endDate,
      daysLeft,
      clientName: projectCompanyName(p) ?? p.client?.name ?? null,
      clientLogo: projectLogo(p),
      manager: p.manager,
      members: p.assignedUsers,
      memberCount: p._count.assignedUsers,
      progress,
      tasks: { total: n(t?.total), done: n(t?.done), overdue: n(t?.overdue) },
      posts: { total: n(po?.total), published: n(po?.published), pendingApproval: n(po?.pendingApproval), pendingClient: n(po?.pendingClient) },
      health,
    }
  })
}

async function businessOverview(canClients: boolean, canUsers: boolean) {
  const [clients, activeProjects, inactiveProjects, employees, activeEmployees] = await Promise.all([
    canClients ? prisma.client.count() : null,
    prisma.project.count({ where: { isActive: true } }),
    prisma.project.count({ where: { isActive: false } }),
    canUsers ? prisma.user.count() : null,
    canUsers ? prisma.user.count({ where: { isActive: true } }) : null,
  ])
  return { clients, activeProjects, inactiveProjects, employees, activeEmployees }
}

/** Open, overdue and recently completed tasks per person, from the assignee join table. */
async function teamWorkload(scope: DashScope, scopedProjects: string[], projectId: string | null, now: Date) {
  if (scope === "team" && !scopedProjects.length) return []
  const filter = projectId
    ? Prisma.sql`AND COALESCE(t.projectId, p.projectId) = ${projectId}`
    : scope === "team"
      ? Prisma.sql`AND COALESCE(t.projectId, p.projectId) IN (${Prisma.join(scopedProjects)})`
      : Prisma.empty
  const since = new Date(now.getTime() - 30 * DAY)
  const rows = await prisma.$queryRaw<{ id: number; name: string; avatar: string | null; open: bigint; overdue: bigint; done30: bigint }[]>(Prisma.sql`
    SELECT u.id, u.name, u.avatar,
           SUM(t.status NOT IN ('DONE', 'CANCELLED')) AS open,
           SUM(t.status NOT IN ('DONE', 'CANCELLED') AND t.dueDate < ${dayBounds(now).startOfToday}) AS overdue,
           SUM(t.status = 'DONE' AND t.completedAt >= ${since}) AS done30
    FROM _TaskAssignees ta
    JOIN tasks t ON t.id = ta.A
    JOIN users u ON u.id = ta.B
    LEFT JOIN posts p ON p.id = t.postId
    WHERE u.isActive = 1 ${filter}
    GROUP BY u.id, u.name, u.avatar
    HAVING open > 0 OR done30 > 0
    ORDER BY open DESC
    LIMIT 12`)
  return rows.map((r) => ({ id: r.id, name: r.name, avatar: r.avatar, open: Number(r.open), overdue: Number(r.overdue), done30: Number(r.done30) }))
}

const POST_ACTION_LABEL: Record<string, string> = {
  SUBMIT: "submitted for approval",
  APPROVE: "approved",
  REJECT: "rejected",
  REQUEST_CHANGES: "requested changes on",
  CLIENT_APPROVE: "client approved",
  CLIENT_REQUEST_CHANGES: "client requested changes on",
  SCHEDULE: "scheduled",
  RESCHEDULE: "rescheduled",
  UNSCHEDULE: "unscheduled",
  PUBLISH: "published",
  CANCEL: "cancelled",
  REOPEN: "reopened",
  EDIT_INVALIDATE: "edited (approval reset)",
  CLIENT_TOGGLE: "changed client approval on",
}

/** Workflow, task and project events, newest first, filtered exactly like the widgets. */
async function recentActivity(o: {
  scope: DashScope; userId: number; email: string; projectId: string | null; scopedProjects: string[]
  showTasks: boolean; showPosts: boolean
}) {
  const projectFilter =
    o.projectId ? { projectId: o.projectId } : o.scope === "team" ? { projectId: { in: o.scopedProjects } } : {}
  const postFilter: Prisma.PostWhereInput =
    o.scope === "client"
      ? { project: { client: { email: o.email } }, ...projectFilter }
      : o.scope === "own"
        ? { OR: [{ assignedToId: o.userId }, { assignedUsers: { some: { id: o.userId } } }], ...projectFilter }
        : projectFilter
  const taskFilter: Prisma.TaskWhereInput =
    o.scope === "own"
      ? { assignees: { some: { id: o.userId } }, ...(o.projectId ? { OR: [{ projectId: o.projectId }, { post: { projectId: o.projectId } }] } : {}) }
      : o.projectId
        ? { OR: [{ projectId: o.projectId }, { post: { projectId: o.projectId } }] }
        : o.scope === "team"
          ? { OR: [{ projectId: { in: o.scopedProjects } }, { post: { projectId: { in: o.scopedProjects } } }] }
          : {}
  const [postEvents, taskEvents, projectEvents] = await Promise.all([
    o.showPosts
      ? prisma.postStatusChange.findMany({
          where: { post: postFilter, ...(o.scope === "client" ? { action: { in: ["CLIENT_APPROVE", "CLIENT_REQUEST_CHANGES", "SCHEDULE", "PUBLISH"] } } : {}) },
          orderBy: { createdAt: "desc" },
          take: 12,
          select: { id: true, action: true, createdAt: true, actorName: true, actor: { select: { name: true } }, post: { select: { id: true, title: true } } },
        })
      : [],
    o.showTasks
      ? prisma.taskEvent.findMany({
          where: { type: { in: ["CREATED", "ASSIGNED", "COMPLETED", "REOPENED"] }, task: taskFilter },
          orderBy: { createdAt: "desc" },
          take: 12,
          select: {
            id: true, type: true, createdAt: true,
            actor: { select: { name: true } }, user: { select: { name: true } },
            task: { select: { id: true, title: true } },
          },
        })
      : [],
    o.scope === "company" || o.scope === "team"
      ? prisma.userActivity.findMany({
          where: { activityType: { in: ["PROJECT_CREATED", "PROJECT_UPDATED"] }, ...(o.projectId ? { projectId: o.projectId } : o.scope === "team" ? { projectId: { in: o.scopedProjects } } : {}) },
          orderBy: { createdAt: "desc" },
          take: 6,
          select: { id: true, activityType: true, createdAt: true, user: { select: { name: true } }, project: { select: { id: true, name: true } } },
        })
      : [],
  ])
  const items = [
    ...postEvents.map((e) => ({
      id: `p-${e.id}`, kind: "post" as const, action: e.action, at: e.createdAt,
      actor: e.actor?.name ?? e.actorName ?? "Someone",
      text: POST_ACTION_LABEL[e.action] ?? e.action.toLowerCase(),
      subject: e.post.title, href: `/dashboard/projects/posts/${e.post.id}`,
    })),
    ...taskEvents.map((e) => ({
      id: `t-${e.id}`, kind: "task" as const, action: e.type, at: e.createdAt,
      actor: e.actor?.name ?? "Someone",
      text: e.type === "CREATED" ? "created task" : e.type === "ASSIGNED" ? `assigned ${e.user?.name ?? "someone"} to` : e.type === "COMPLETED" ? "completed" : "reopened",
      subject: e.task.title, href: `/dashboard/tasks?task=${e.task.id}`,
    })),
    ...projectEvents.map((e) => ({
      id: `a-${e.id}`, kind: "project" as const, action: e.activityType, at: e.createdAt,
      actor: e.user?.name ?? "Someone",
      text: e.activityType === "PROJECT_CREATED" ? "created project" : "updated project",
      subject: e.project?.name ?? "a project", href: e.project ? `/dashboard/projects/${e.project.id}` : "/dashboard/projects",
    })),
  ]
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 12)
}
