import { prisma } from "@/lib/prisma"
import { appUrl, sendTemplateInBackground, usersAsRecipients } from "@/lib/mail/send"

/** Email the people newly put on a project (never the person who did it). */
export async function emailNewProjectMembers(project: { id: string; name: string }, userIds: number[], actor: { id: number; name?: string | null }) {
  const to = await usersAsRecipients(userIds, actor.id)
  if (!to.length) return
  const full = await prisma.project.findUnique({ where: { id: project.id }, select: { client: { select: { name: true, company: true } }, clientCompany: { select: { name: true } } } })
  sendTemplateInBackground({
    key: "project.assigned",
    to,
    actorId: actor.id,
    entity: { type: "Project", id: project.id },
    vars: {
      projectName: project.name,
      clientName: full?.clientCompany?.name ?? full?.client?.company ?? full?.client?.name ?? "the client",
      assignedBy: actor.name ?? "Someone",
      projectUrl: appUrl(`/dashboard/projects/${project.id}`),
    },
  })
}
