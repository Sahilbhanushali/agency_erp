import { type NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { sealSecret } from "@/lib/credentials/vault"
import { CREDENTIAL_SELECT, withoutNotes } from "@/lib/credentials/shape"
import { credentialSchema } from "@/lib/validation/credential"
import { clientIp } from "@/lib/rate-limit"
import { parsePagination } from "@/lib/pagination"

export const dynamic = "force-dynamic"

/**
 * Stored logins. A credential belongs to a client's project, or stands alone as an
 * internal one when clientId and projectId are both null.
 *
 * The list NEVER returns passwords — not even encrypted. It used to decrypt every
 * password in the table and hand them to anyone with a session. Reveal one at a time
 * through GET /api/credentials/[id]/reveal, which audits who looked.
 */
const listSelect = CREDENTIAL_SELECT

/**
 * Filters: `?scope=internal` (no client), `?scope=client` (has one), `?clientId=`,
 * `?projectId=`, `?category=`, `?search=` over label, platform, username and location.
 */
export async function GET(request: NextRequest) {
  const auth = await requireCan("credentials", "read")
  if (!auth.ok) return auth.response

  try {
    const query = request.nextUrl.searchParams
    const scope = query.get("scope")
    const search = query.get("search")?.trim()

    const where: Prisma.CredentialWhereInput = {
      ...(scope === "internal" ? { clientId: null } : {}),
      ...(scope === "client" ? { clientId: { not: null } } : {}),
      ...(query.get("clientId") ? { clientId: query.get("clientId")! } : {}),
      ...(query.get("projectId") ? { projectId: query.get("projectId")! } : {}),
      ...(query.get("category") ? { category: query.get("category")! } : {}),
      ...(search
        ? {
            OR: [
              { label: { contains: search } },
              { platform: { contains: search } },
              { userId: { contains: search } },
              { location: { contains: search } },
              { category: { contains: search } },
              { url: { contains: search } },
              { client: { name: { contains: search } } },
              { project: { name: { contains: search } } },
            ],
          }
        : {}),
    }

    // The table pages (`?page=`); the spreadsheet export reads the full list.
    const pagination = parsePagination(query)

    const [credentials, total, categories] = await Promise.all([
      prisma.credential.findMany({
        where,
        select: listSelect,
        orderBy: [{ category: "asc" }, { label: "asc" }, { id: "asc" }],
        ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
      }),
      pagination ? prisma.credential.count({ where }) : Promise.resolve(0),
      // The category list drives the filter, so it comes from the data rather than a
      // hardcoded enum — new kinds of credential need no code change.
      prisma.credential.findMany({
        where: { category: { not: null } },
        select: { category: true },
        distinct: ["category"],
        orderBy: { category: "asc" },
      }),
    ])

    return NextResponse.json({
      credentials: credentials.map(withoutNotes),
      categories: categories.map((row) => row.category).filter(Boolean),
      ...(pagination
        ? {
            total,
            page: pagination.page,
            pageSize: pagination.pageSize,
            totalPages: Math.max(1, Math.ceil(total / pagination.pageSize)),
          }
        : {}),
    })
  } catch (error) {
    console.error("[credentials] list failed:", error)
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCan("credentials", "create")
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()

    // The old endpoint only accepted { clientId, projectId, platforms[] }. Both shapes
    // work now: a bare object is one credential, `platforms` is still a batch.
    const items: unknown[] = Array.isArray(body?.platforms)
      ? body.platforms.map((entry: Record<string, unknown>) => ({
          label: entry.label ?? entry.platform ?? "",
          category: body.category,
          clientId: body.clientId ?? null,
          projectId: body.projectId ?? null,
          location: body.location ?? "",
          platform: entry.platform,
          userId: entry.userId,
          password: entry.password,
          url: entry.url,
          notes: entry.notes,
        }))
      : [body]

    const parsed = items.map((item) => credentialSchema.safeParse(item))
    const failure = parsed.find((result) => !result.success)
    if (failure && !failure.success) {
      return NextResponse.json(
        { error: "Invalid input", details: failure.error.flatten().fieldErrors },
        { status: 422 },
      )
    }
    const inputs = parsed.flatMap((result) => (result.success ? [result.data] : []))

    // A project must belong to the client it is filed under; an internal credential
    // may have neither.
    for (const input of inputs) {
      if (input.projectId && !input.clientId) {
        return NextResponse.json(
          { error: "A credential filed under a project also needs its client." },
          { status: 422 },
        )
      }
      if (input.clientId) {
        const client = await prisma.client.findUnique({
          where: { id: input.clientId },
          select: { id: true },
        })
        if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 })
      }
      if (input.projectId) {
        const project = await prisma.project.findUnique({
          where: { id: input.projectId },
          select: { id: true, clientId: true },
        })
        if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 })
        if (project.clientId !== input.clientId) {
          return NextResponse.json(
            { error: "That project belongs to a different client." },
            { status: 422 },
          )
        }
      }
    }

    const created = await prisma.$transaction(
      inputs.map((input) =>
        prisma.credential.create({
          data: {
            ...input,
            password: sealSecret(input.password, "password"),
            notes: input.notes ? sealSecret(input.notes, "notes") : null,
          },
          select: listSelect,
        }),
      ),
    )

    await logAuditAction({
      userId: String(auth.userId),
      action: "CREATE",
      entityType: "Credential",
      entityId: created.map((credential) => credential.id).join(","),
      // Never the password, not even encrypted.
      newValues: JSON.stringify(
        created.map((c) => ({ label: c.label, platform: c.platform, clientId: c.clientId })),
      ),
      ipAddress: clientIp(request.headers) || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    })

    return NextResponse.json({ credentials: created.map(withoutNotes) }, { status: 201 })
  } catch (error) {
    console.error("[credentials] create failed:", error)
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
  }
}
