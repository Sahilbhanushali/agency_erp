import { type NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/api-auth";
import { logAuditAction } from "@/lib/audit";
import { contractSchema } from "@/lib/validation/contract";
import { clientIp } from "@/lib/rate-limit"
import { parsePagination } from "@/lib/pagination";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireCan("contracts", "read");
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get("clientId");
    const status = searchParams.get("status");
    const type = searchParams.get("type");
    const search = searchParams.get("search")?.trim().toLowerCase();

    const where: any = {};

    if (clientId) where.clientId = clientId;
    if (status && status !== "ALL") where.status = status;
    if (type && type !== "ALL") where.type = type;

    if (search) {
      where.OR = [
        { title: { contains: search } },
        { contractNumber: { contains: search } },
        { client: { name: { contains: search } } },
        { client: { company: { contains: search } } },
      ];
    }

    const pagination = parsePagination(searchParams);
    const now = new Date();
    const thirtyDaysFromNow = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    const activeRetainer = { AND: [where, { status: "ACTIVE" as const, type: "RETAINER" as const }] };

    // Metrics are aggregated in the database over the same filters, so they describe
    // every matching contract, not just the page on screen.
    const [contracts, totalContracts, activeRetainers, monthlyRetainer, expiringCount] = await Promise.all([
      prisma.contract.findMany({
        where,
        include: {
          client: {
            select: {
              id: true,
              name: true,
              company: true,
              email: true,
              avatar: true,
            },
          },
          project: {
            select: {
              id: true,
              name: true,
            },
          },
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
      }),
      prisma.contract.count({ where }),
      prisma.contract.count({ where: activeRetainer }),
      prisma.contract.aggregate({
        where: { AND: [activeRetainer, { billingCycle: "MONTHLY" as const }] },
        _sum: { value: true },
      }),
      prisma.contract.count({
        where: { AND: [where, { status: "ACTIVE" as const, renewalDate: { gte: now, lte: thirtyDaysFromNow } }] },
      }),
    ]);

    return NextResponse.json({
      contracts,
      ...(pagination
        ? {
            total: totalContracts,
            page: pagination.page,
            pageSize: pagination.pageSize,
            totalPages: Math.max(1, Math.ceil(totalContracts / pagination.pageSize)),
          }
        : {}),
      metrics: {
        totalContracts,
        activeRetainers,
        monthlyRetainerValue: Number(monthlyRetainer._sum.value ?? 0),
        expiringCount,
      },
    });
  } catch (error) {
    console.error("[contracts] GET failed:", error);
    return NextResponse.json({ error: "Failed to load contracts" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCan("contracts", "create");
  if (!auth.ok) return auth.response;

  try {
    const json = await request.json();
    const parsed = contractSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
        { status: 422 }
      );
    }

    const data = parsed.data;

    // Generate sequential contract number if not provided
    let contractNumber = data.contractNumber;
    if (!contractNumber) {
      const year = new Date().getFullYear();
      const count = await prisma.contract.count({
        where: {
          createdAt: {
            gte: new Date(`${year}-01-01`),
          },
        },
      });
      contractNumber = `CNT-${year}-${String(count + 1).padStart(4, "0")}`;
    }

    const contract = await prisma.contract.create({
      data: {
        clientId: data.clientId,
        projectId: data.projectId,
        createdById: auth.userId,
        contractNumber,
        title: data.title,
        type: data.type,
        status: data.status,
        value: data.value,
        currency: data.currency,
        billingCycle: data.billingCycle,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : null,
        renewalDate: data.renewalDate ? new Date(data.renewalDate) : null,
        autoRenew: data.autoRenew,
        noticePeriodDays: data.noticePeriodDays,
        retainerHours: data.retainerHours,
        deliverableQuota: data.deliverableQuota ? (data.deliverableQuota as any) : undefined,
        documentUrl: data.documentUrl,
        signedAt: data.signedAt ? new Date(data.signedAt) : null,
        signedBy: data.signedBy,
        notes: data.notes,
      },
      include: {
        client: { select: { id: true, name: true } },
        project: { select: { id: true, name: true } },
      },
    });

    await logAuditAction({
      userId: String(auth.userId),
      action: "CREATE",
      entityType: "Contract",
      entityId: contract.id,
      newValues: JSON.stringify({
        title: contract.title,
        type: contract.type,
        value: contract.value,
        clientId: contract.clientId,
      }),
      ipAddress: clientIp(request.headers) || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    });

    return NextResponse.json({ contract }, { status: 201 });
  } catch (error) {
    console.error("[contracts] POST failed:", error);
    return NextResponse.json({ error: "Failed to create contract" }, { status: 500 });
  }
}
