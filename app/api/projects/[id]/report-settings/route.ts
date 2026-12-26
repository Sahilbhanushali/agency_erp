import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { can, requireCan } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { prisma } from "@/lib/prisma"
import { projectVisible } from "@/lib/content-calendar/access"
import { PROJECT_STATUS_JOB } from "@/lib/reports/project-status"

export const dynamic = "force-dynamic"

/**
 * Who gets this project's status report: its manager always; its team lead when the
 * report is on for them (this project's setting, or the default on the scheduled job).
 * Team members never do.
 *
 *   GET    the current setting, who it resolves to, and whether the caller may change it
 *   PATCH  { teamLeadId?: number | null, teamLeadReport?: boolean | null }
 *          null teamLeadReport = follow the default. Admins (settings:update) and the
 *          project's own manager may change it.
 */

const Patch = z
  .object({
    teamLeadId: z.number().int().positive().nullable().optional(),
    teamLeadReport: z.boolean().nullable().optional(),
  })
  .strict()
  .refine((v) => v.teamLeadId !== undefined || v.teamLeadReport !== undefined, "Nothing to change")

const PERSON = { id: true, name: true, email: true, avatar: true, isActive: true } as const

async function load(id: string) {
  const [project, job] = await Promise.all([
    prisma.project.findUnique({
      where: { id },
      select: {
        id: true,
        managerId: true,
        teamLeadReport: true,
        manager: { select: PERSON },
        teamLead: { select: PERSON },
        assignedUsers: { select: PERSON, orderBy: { name: "asc" } },
      },
    }),
    prisma.scheduledJob.findUnique({ where: { key: PROJECT_STATUS_JOB }, select: { options: true, recipientMode: true } }),
  ])
  return { project, job }
}

function view(data: Awaited<ReturnType<typeof load>>, canEdit: boolean) {
  const { project, job } = data
  const byDefault = (job?.options as { teamLeads?: unknown } | null)?.teamLeads === true
  const leadGetsIt = !!project!.teamLead && (project!.teamLeadReport ?? byDefault)
  const strip = (u: { id: number; name: string | null; email: string; avatar: string | null; isActive: boolean } | null) =>
    u && { id: u.id, name: u.name, avatar: u.avatar, isActive: u.isActive, ...(canEdit ? { email: u.email } : {}) }
  return {
    manager: strip(project!.manager),
    teamLead: strip(project!.teamLead),
    teamLeadReport: project!.teamLeadReport,
    teamLeadsByDefault: byDefault,
    // "Only the people I choose" on the job sends to that list alone, managers included.
    onlyChosenRecipients: job?.recipientMode === "EXPLICIT",
    leadGetsReport: leadGetsIt,
    candidates: canEdit
      ? project!.assignedUsers.filter((u) => u.isActive && u.id !== project!.managerId).map((u) => ({ id: u.id, name: u.name, email: u.email }))
      : [],
    canEdit,
  }
}

async function gate(id: string, action: "read" | "update") {
  const auth = await requireCan("projects", action)
  if (!auth.ok) return { ok: false as const, response: auth.response }
  if (!(await projectVisible(auth.session, auth.userId, id))) {
    return { ok: false as const, response: NextResponse.json({ error: "Project not found" }, { status: 404 }) }
  }
  return { ok: true as const, session: auth.session, userId: auth.userId }
}

async function mayEdit(session: Parameters<typeof can>[0], userId: number, managerId: number | null) {
  if (!(await can(session, "projects", "update"))) return false
  return managerId === userId || (await can(session, "settings", "update"))
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await gate(id, "read")
  if (!auth.ok) return auth.response
  try {
    const data = await load(id)
    if (!data.project) return NextResponse.json({ error: "Project not found" }, { status: 404 })
    return NextResponse.json(view(data, await mayEdit(auth.session, auth.userId, data.project.managerId)))
  } catch (error) {
    console.error("[projects/report-settings] load failed:", error)
    return NextResponse.json({ error: "Could not load the report settings" }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await gate(id, "update")
  if (!auth.ok) return auth.response

  const parsed = Patch.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 422 })
  const patch = parsed.data

  try {
    const before = await load(id)
    if (!before.project) return NextResponse.json({ error: "Project not found" }, { status: 404 })
    if (!(await mayEdit(auth.session, auth.userId, before.project.managerId))) {
      return NextResponse.json({ error: "Only an admin or this project's manager can change who gets its report" }, { status: 403 })
    }
    // The lead comes from the project's own team, and must be someone who can sign in.
    if (patch.teamLeadId) {
      const member = before.project.assignedUsers.find((u) => u.id === patch.teamLeadId)
      if (!member) return NextResponse.json({ error: "Choose someone on this project's team" }, { status: 422 })
      if (!member.isActive) return NextResponse.json({ error: `${member.name ?? "That person"} is deactivated` }, { status: 422 })
      if (member.id === before.project.managerId) return NextResponse.json({ error: "The manager already gets the report" }, { status: 422 })
    }

    await prisma.project.update({
      where: { id },
      data: {
        ...(patch.teamLeadId !== undefined ? { teamLeadId: patch.teamLeadId } : {}),
        ...(patch.teamLeadReport !== undefined ? { teamLeadReport: patch.teamLeadReport } : {}),
      },
    })
    await logAuditAction({
      action: "PROJECT_REPORT_RECIPIENTS_UPDATE",
      userId: String(auth.userId),
      entityType: "Project",
      entityId: id,
      oldValues: JSON.stringify({ teamLeadId: before.project.teamLead?.id ?? null, teamLeadReport: before.project.teamLeadReport }),
      newValues: JSON.stringify(patch),
    })

    const after = await load(id)
    return NextResponse.json(view(after, true))
  } catch (error) {
    console.error("[projects/report-settings] update failed:", error)
    return NextResponse.json({ error: "Could not save the report settings" }, { status: 500 })
  }
}
