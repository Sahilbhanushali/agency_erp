import { type NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { logAuditAction } from "@/lib/audit"
import { can, hasPermission, requireCan, requireSession } from "@/lib/api-auth"
import { sendOnboardingInviteEmail } from "@/lib/email"
import bcrypt from "bcryptjs"
import { issuePasswordToken } from "@/lib/password-token"
import { clientIp } from "@/lib/rate-limit"
import { paginated, parsePagination } from "@/lib/pagination"

export const dynamic = "force-dynamic"

/**
 * Staff list.
 *
 * Two payloads, because assigning work and administering people are different jobs:
 *   - `users:read` gets the full record (email, account state, projects).
 *   - any signed-in user gets a directory: id, name, role, avatar. Every assignment
 *     dropdown in the app needs that much — a manager must be able to pick a designer
 *     for a project without being able to administer accounts.
 *
 * Gating the whole endpoint on `users:read` is what emptied those dropdowns; the fix is
 * to narrow the response, not to deny the request.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireSession()
    if (!auth.ok) return auth.response
    const session = auth.session
    const canSeeFullRecords = await can(session, "users", "read")

    // Extract role(s) from query params
    const { searchParams } = new URL(request.url)
    const roleParam = searchParams.get("role")

    /**
     * Deactivated people are left out by default.
     *
     * This endpoint feeds every assignment dropdown in the app, and offering somebody
     * who can no longer sign in is how work gets assigned to nobody. Only the account
     * administration screen opts back in, and only if it may see full records — a
     * directory consumer has no business listing deactivated accounts at all.
     *
     * Existing assignments are unaffected: they render from the post's or project's own
     * relation, not from this list, so history keeps its attribution.
     */
    const includeInactive =
      canSeeFullRecords && searchParams.get("includeInactive") === "1"

    // With access to deactivated accounts, `?status=active|inactive|all` narrows the list
    // (the user-management filter); without it, only active accounts are ever returned.
    const statusParam = searchParams.get("status")
    let whereClause: Record<string, unknown> = !includeInactive
      ? { isActive: true }
      : statusParam === "active"
        ? { isActive: true }
        : statusParam === "inactive"
          ? { isActive: false }
          : {}

    if (roleParam) {
      // Support multiple roles: /api/users?role=Designer,Video%20Editor
      const roles = roleParam.split(",").map((r) => r.trim())
      whereClause = {
        ...whereClause,
        role: {
          name: { in: roles },
        },
      }
    }

    // Paging and server-side search for the account administration table. Without
    // `page` this stays the full list every assignment dropdown reads.
    const pagination = parsePagination(searchParams)
    const search = searchParams.get("search")?.trim().slice(0, 100)
    if (pagination && search) {
      whereClause = {
        ...whereClause,
        OR: [{ name: { contains: search } }, ...(canSeeFullRecords ? [{ email: { contains: search } }] : [])],
      }
    }

    const users = await prisma.user.findMany({
      where: whereClause,
      ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
      select: {
        id: true,
        name: true,
        email: true,
        password: true,
        role: { select: { name: true } },
        avatar: true,
        createdAt: true,
        isActive: true,
        deactivatedAt: true,
        assignedProjects: { select: { name: true, id: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    })

    const formattedUsers = users.map((user: any) =>
      canSeeFullRecords
        ? {
            id: user.id.toString(),
            name: user.name,
            email: user.email,
            role: user.role?.name || null,
            avatar: user.avatar,
            hasPassword: !!user.password,
            createdAt: user.createdAt,
            // Only in the full-records view; the directory view below deliberately
            // says nothing about anyone's account state.
            isActive: user.isActive,
            deactivatedAt: user.deactivatedAt,
            assignedProjects: user.assignedProjects.map((project: any) => ({
              name: project.name,
              id: project.id.toString(),
            })),
          }
        : // Directory view: enough to pick someone from a dropdown, nothing more.
          // No email, no account state, no project history.
          {
            id: user.id.toString(),
            name: user.name,
            role: user.role?.name || null,
            avatar: user.avatar,
          },
    )

    if (!pagination) return NextResponse.json(formattedUsers)

    const activeScope = includeInactive ? {} : { isActive: true }
    const [total, withoutRole] = await Promise.all([
      prisma.user.count({ where: whereClause }),
      // For the "accounts with no role" warning, which must count everyone, not one page.
      canSeeFullRecords ? prisma.user.count({ where: { ...activeScope, roleId: null } }) : Promise.resolve(0),
    ])
    return NextResponse.json({ ...paginated(formattedUsers, total, pagination), withoutRole })
  } catch (error) {
    console.error("Error fetching users:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireCan("users", "create")
    if (!auth.ok) return auth.response
    const session = auth.session

    const body = await request.json()
    const { name, email, role, password, sendInvite = true } = body

    // Validate input
    if (!name || !email || !role) {
      return NextResponse.json({ error: "Name, email, and role are required" }, { status: 400 })
    }

    // Check if role exists
    const roleObj = await prisma.role.findUnique({ where: { name: role } })
    if (!roleObj) {
      return NextResponse.json({ error: "Invalid role" }, { status: 400 })
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({ where: { email } })
    if (existingUser) {
      return NextResponse.json({ error: "User with this email already exists" }, { status: 400 })
    }

    let hashedPassword: string | null = null
    const shouldSendInvite = sendInvite || !password

    if (password && !shouldSendInvite) {
      hashedPassword = await bcrypt.hash(password, 10)
    }

    // Create user
    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        roleId: roleObj.id,
      },
      include: {
        role: { select: { name: true } },
      },
    })

    let inviteSent = false
    let inviteError: string | null = null

    // If onboarding invite is requested or no password was provided:
    if (shouldSendInvite) {
      try {
        // Revokes any earlier token for this email; only the hash is stored.
        const setupToken = await issuePasswordToken(email, 48 * 3600 * 1000) // 48 hours validity

        // Dispatch onboarding email
        await sendOnboardingInviteEmail({
          email,
          name,
          role: roleObj.name,
          token: setupToken,
          actorId: auth.userId,
        })

        inviteSent = true
      } catch (err: any) {
        console.error("Failed to send onboarding email:", err)
        inviteError = err.message || "Failed to dispatch email"
      }
    }

    // Log audit action
    await logAuditAction({
      userId: String(session.user.id),
      action: "CREATE",
      entityType: "User",
      entityId: String(user.id),
      newValues: JSON.stringify({
        name,
        email,
        role,
        inviteSent,
        hasPassword: !!hashedPassword,
      }),
      ipAddress: clientIp(request.headers) || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    })

    return NextResponse.json({
      message: inviteSent
        ? "User registered and onboarding invitation email sent successfully"
        : "User created successfully",
      user: {
        id: user.id.toString(),
        name: user.name,
        email: user.email,
        role: user.role?.name,
        hasPassword: !!hashedPassword,
      },
      inviteSent,
      inviteError,
    }, { status: 201 })
  } catch (error) {
    console.error("Error creating user:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}