import { type NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/api-auth";
import { LeadStatus } from "@prisma/client";
import { parsePagination } from "@/lib/pagination";
import { inactiveUsersResponse } from "@/lib/users/active";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireCan("leads", "read");
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search");
    const status = searchParams.get("status") as LeadStatus | null;
    const assignedToId = searchParams.get("assignedToId");

    const where: any = {};

    if (status && Object.values(LeadStatus).includes(status)) {
      where.status = status;
    }

    if (assignedToId && assignedToId !== "ALL") {
      where.assignedToId = parseInt(assignedToId, 10);
    }

    if (search) {
      const q = search.trim();
      where.OR = [
        { title: { contains: q } },
        { name: { contains: q } },
        { company: { contains: q } },
        { email: { contains: q } },
        { phone: { contains: q } },
      ];
    }

    // The table view pages (`?page=`); the Kanban board needs every lead in its columns.
    const pagination = parsePagination(searchParams);

    const [leads, total, byStatus] = await Promise.all([
      prisma.lead.findMany({
        where,
        include: {
          assignedTo: { select: { id: true, name: true, email: true, avatar: true } },
          createdBy: { select: { id: true, name: true } },
          activities: {
            orderBy: { createdAt: "desc" },
            take: 3,
          },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
      }),
      pagination ? prisma.lead.count({ where }) : Promise.resolve(0),
      // Pipeline metrics over every lead, aggregated in the database rather than by
      // loading each row.
      prisma.lead.groupBy({ by: ["status"], _count: { _all: true }, _sum: { estimatedValue: true } }),
    ]);

    let totalLeads = 0;
    let pipelineValue = 0;
    let wonValue = 0;
    let wonCount = 0;
    for (const row of byStatus) {
      const count = row._count._all;
      const value = Number(row._sum.estimatedValue ?? 0);
      totalLeads += count;
      if (row.status !== "LOST") pipelineValue += value;
      if (row.status === "WON") {
        wonValue += value;
        wonCount += count;
      }
    }

    const winRate = totalLeads > 0 ? Math.round((wonCount / totalLeads) * 100) : 0;

    return NextResponse.json({
      leads,
      ...(pagination
        ? {
            total,
            page: pagination.page,
            pageSize: pagination.pageSize,
            totalPages: Math.max(1, Math.ceil(total / pagination.pageSize)),
          }
        : {}),
      metrics: {
        totalLeads,
        pipelineValue,
        wonValue,
        wonCount,
        winRate,
      },
    });
  } catch (error: any) {
    console.error("[leads GET] error:", error);
    return NextResponse.json({ error: "Failed to load leads" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireCan("leads", "create");
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const body = await request.json();
    const {
      title,
      name,
      company,
      email,
      phone,
      source,
      status,
      estimatedValue,
      currency,
      assignedToId,
      notes,
      requirements,
      nextFollowUp,
      website,
      city,
      country,
    } = body;

    if (!title || !name) {
      return NextResponse.json(
        { error: "Lead title and contact name are required" },
        { status: 400 }
      );
    }

    const currentUserId = parseInt(session.user.id, 10);

    const parsedAssignedId = assignedToId && !isNaN(parseInt(assignedToId, 10)) ? parseInt(assignedToId, 10) : null;
    const parsedEstimatedValue = estimatedValue !== undefined && estimatedValue !== "" && !isNaN(Number(estimatedValue)) ? Number(estimatedValue) : null;
    const parsedFollowUp = nextFollowUp && !isNaN(new Date(nextFollowUp).getTime()) ? new Date(nextFollowUp) : null;

    const inactive = await inactiveUsersResponse([parsedAssignedId]);
    if (inactive) return inactive;

    const lead = await prisma.lead.create({
      data: {
        title,
        name,
        company: company || null,
        email: email || null,
        phone: phone || null,
        source: source || "INBOUND",
        status: status || "NEW",
        estimatedValue: parsedEstimatedValue,
        currency: currency || "INR",
        assignedToId: parsedAssignedId,
        createdById: currentUserId,
        notes: notes || null,
        requirements: requirements || null,
        nextFollowUp: parsedFollowUp,
        website: website || null,
        city: city || null,
        country: country || null,
        activities: {
          create: {
            userId: currentUserId,
            type: "CREATED",
            content: `Lead created by ${session.user.name || "User"}.`,
          },
        },
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true, avatar: true } },
        activities: true,
      },
    });

    return NextResponse.json(lead, { status: 201 });
  } catch (error: any) {
    console.error("[leads POST] error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
