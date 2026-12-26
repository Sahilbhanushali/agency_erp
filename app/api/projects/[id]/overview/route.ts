import { type NextRequest, NextResponse } from "next/server"
import { dayBounds } from "@/lib/tasks/due"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { can, requireCan } from "@/lib/api-auth"
import { PUBLIC_USER_SELECT } from "@/lib/users/public"
import { stageOf, STAGE_LABELS, type WorkflowStage, type WorkflowStatus } from "@/lib/posts/workflow-rules"
import { projectCompanyName, projectLogo } from "@/lib/client-company"

export const dynamic = "force-dynamic"

/**
 * Everything the project page header and Overview tab need, as counts — the page no
 * longer downloads every post with its assets to count them in the browser. Lists
 * (tasks, posts, files, activity) are separate paginated endpoints.
 */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireCan("projects", "read")
  if (!auth.ok) return auth.response
  const { id } = await context.params
  try {
    const now = new Date()
    const project = await prisma.project.findUnique({
      where: { id },
      select: {
        id: true, name: true, description: true, image: true, isActive: true,
        startDate: true, endDate: true, createdAt: true, updatedAt: true, postTypes: true, type: true, budget: true,
        client: { select: { id: true, name: true, email: true, phone: true, company: true, avatar: true } },
        clientCompany: { select: { id: true, name: true, logo: true } },
        manager: { select: PUBLIC_USER_SELECT },
        teamLeadId: true,
        assignedUsers: { select: PUBLIC_USER_SELECT, orderBy: { name: "asc" } },
      },
    })
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 })

    const taskInProject: Prisma.TaskWhereInput = { OR: [{ projectId: id }, { post: { projectId: id } }] }
    const memberIds = [...new Set([project.manager?.id, ...project.assignedUsers.map((u) => u.id)].filter((x): x is number => !!x))]
    const [taskStatus, overdue, postGroups, typeGroups, [canEdit, canCreatePost, canCreateTask]] = await Promise.all([
      prisma.task.groupBy({ by: ["status"], where: taskInProject, _count: true }),
      prisma.task.count({ where: { AND: [taskInProject, { status: { notIn: ["DONE", "CANCELLED"] }, dueDate: { lt: dayBounds(now).startOfToday } }] } }),
      prisma.post.groupBy({ by: ["status", "requiresClientApproval"], where: { projectId: id }, _count: true }),
      prisma.post.groupBy({ by: ["type", "status"], where: { projectId: id, status: { not: "CANCELLED" } }, _count: true }),
      Promise.all([can(auth.session, "projects", "update"), can(auth.session, "posts", "create"), can(auth.session, "tasks", "create")]),
    ])

    // Per-member load on THIS project: open/done tasks and assigned posts.
    const [memberTasks, memberPosts] = memberIds.length
      ? await Promise.all([
          prisma.$queryRaw<{ uid: number; open: bigint; done: bigint; overdue: bigint }[]>(Prisma.sql`
            SELECT ta.B AS uid,
                   SUM(t.status NOT IN ('DONE', 'CANCELLED')) AS open,
                   SUM(t.status = 'DONE') AS done,
                   SUM(t.status NOT IN ('DONE', 'CANCELLED') AND t.dueDate < ${dayBounds(now).startOfToday}) AS overdue
            FROM _TaskAssignees ta JOIN tasks t ON t.id = ta.A LEFT JOIN posts p ON p.id = t.postId
            WHERE COALESCE(t.projectId, p.projectId) = ${id} AND ta.B IN (${Prisma.join(memberIds)})
            GROUP BY ta.B`),
          prisma.$queryRaw<{ uid: number; posts: bigint }[]>(Prisma.sql`
            SELECT u.uid, COUNT(DISTINCT u.pid) AS posts FROM (
              SELECT assignedToId AS uid, id AS pid FROM posts WHERE projectId = ${id} AND assignedToId IS NOT NULL AND status <> 'CANCELLED'
              UNION ALL
              SELECT pa.B AS uid, p.id AS pid FROM _PostAssignees pa JOIN posts p ON p.id = pa.A WHERE p.projectId = ${id} AND p.status <> 'CANCELLED'
            ) u WHERE u.uid IN (${Prisma.join(memberIds)}) GROUP BY u.uid`),
        ])
      : [[], []]

    const tc = Object.fromEntries(taskStatus.map((t) => [t.status, t._count])) as Record<string, number>
    const stages = Object.fromEntries(Object.keys(STAGE_LABELS).map((k) => [k, 0])) as Record<WorkflowStage, number>
    for (const g of postGroups) stages[stageOf({ status: g.status as WorkflowStatus, requiresClientApproval: g.requiresClientApproval })] += g._count
    const tasksTotal = (tc.TODO ?? 0) + (tc.IN_PROGRESS ?? 0) + (tc.BLOCKED ?? 0) + (tc.DONE ?? 0)
    const postsTotal = Object.entries(stages).reduce((a, [k, v]) => (k === "CANCELLED" ? a : a + v), 0)
    const work = tasksTotal + postsTotal
    const finished = (tc.DONE ?? 0) + stages.PUBLISHED

    // Deliverables per content type: planned (project targets) vs created vs published.
    const planned = (project.postTypes && typeof project.postTypes === "object" ? project.postTypes : {}) as Record<string, number>
    const types = new Map<string, { type: string; planned: number; created: number; published: number }>()
    for (const [t, n] of Object.entries(planned)) types.set(t.toUpperCase(), { type: t.toUpperCase(), planned: Number(n) || 0, created: 0, published: 0 })
    for (const g of typeGroups) {
      const row = types.get(g.type) ?? { type: g.type, planned: 0, created: 0, published: 0 }
      row.created += g._count
      if (g.status === "POSTED") row.published += g._count
      types.set(g.type, row)
    }

    const mt = new Map(memberTasks.map((r) => [Number(r.uid), r]))
    const mp = new Map(memberPosts.map((r) => [Number(r.uid), Number(r.posts)]))
    const member = (u: (typeof project.assignedUsers)[number], role: string) => ({
      ...u,
      projectRole: role,
      openTasks: Number(mt.get(u.id)?.open ?? 0),
      doneTasks: Number(mt.get(u.id)?.done ?? 0),
      overdueTasks: Number(mt.get(u.id)?.overdue ?? 0),
      posts: mp.get(u.id) ?? 0,
    })
    const team = [
      ...(project.manager ? [member(project.manager, "Project manager")] : []),
      ...project.assignedUsers.filter((u) => u.id !== project.manager?.id).map((u) => member(u, u.id === project.teamLeadId ? "Team lead" : "Team member")),
    ]

    const daysLeft = project.endDate ? Math.ceil((project.endDate.getTime() - now.getTime()) / 86_400_000) : null
    const progress = work ? Math.round((finished / work) * 100) : null
    const health = !project.isActive
      ? "inactive"
      : overdue > 0 || (daysLeft !== null && daysLeft < 0 && (progress ?? 0) < 100)
        ? "attention"
        : daysLeft !== null && daysLeft <= 7
          ? "due_soon"
          : "on_track"

    return NextResponse.json({
      project: {
        ...project,
        postTypes: undefined,
        teamLeadId: undefined,
        // The agreed price is commercial: only people who can edit the project see it.
        budget: canEdit && project.budget !== null ? project.budget.toString() : null,
        clientName: projectCompanyName(project) ?? project.client?.name ?? null,
        clientLogo: projectLogo(project),
      },
      progress,
      health,
      daysLeft,
      tasks: { total: tasksTotal, done: tc.DONE ?? 0, inProgress: tc.IN_PROGRESS ?? 0, todo: tc.TODO ?? 0, blocked: tc.BLOCKED ?? 0, cancelled: tc.CANCELLED ?? 0, overdue },
      posts: {
        total: postsTotal,
        stages: (Object.keys(stages) as WorkflowStage[]).map((s) => ({ stage: s, label: STAGE_LABELS[s], count: stages[s] })),
      },
      deliverables: [...types.values()].sort((a, b) => b.planned - a.planned || b.created - a.created),
      team,
      can: { edit: canEdit, createPost: canCreatePost, createTask: canCreateTask },
    })
  } catch (error) {
    console.error("[projects/overview] failed:", error)
    return NextResponse.json({ error: "Could not load the project" }, { status: 500 })
  }
}
