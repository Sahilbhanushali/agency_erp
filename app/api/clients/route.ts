import { type NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/api-auth";
import { paginated, parsePagination } from "@/lib/pagination";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { CLIENT_ENGAGEMENTS } from "@/lib/projects/types";
import path from "path";
import fs from "fs/promises";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireCan("clients", "create");
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const formData = await request.formData();
    const name = formData.get("name") as string;
    const email = formData.get("email") as string;
    const phone = formData.get("phone") as string | null;
    const altPhone = formData.get("altPhone") as string | null;
    const company = formData.get("company") as string | null;
    const website = formData.get("website") as string | null;
    const industry = formData.get("industry") as string | null;
    const status = (formData.get("status") as string) || "ACTIVE";
    const address = formData.get("address") as string | null;
    const city = formData.get("city") as string | null;
    const state = formData.get("state") as string | null;
    const country = (formData.get("country") as string) || "India";
    const postalCode = formData.get("postalCode") as string | null;
    const gstin = formData.get("gstin") as string | null;
    const panNumber = formData.get("panNumber") as string | null;
    const notes = formData.get("notes") as string | null;
    const avatarFile = formData.get("avatar") as File | null;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Client name is required" }, { status: 400 });
    }
    const engagement = z.enum(CLIENT_ENGAGEMENTS).safeParse(formData.get("engagement") || "RETAINER");
    if (!engagement.success) {
      return NextResponse.json({ error: "Engagement must be Retainer or One-time project" }, { status: 422 });
    }

    let avatarUrl: string | null = null;
    if (avatarFile && avatarFile.size > 0) {
      const buffer = Buffer.from(await avatarFile.arrayBuffer());
      const uploadDir = path.join(process.cwd(), "public", "uploads", "clients");
      await fs.mkdir(uploadDir, { recursive: true });

      const safeName = avatarFile.name.replace(/[^a-zA-Z0-9.-]/g, "_");
      const filename = `${Date.now()}-${safeName}`;
      const filePath = path.join(uploadDir, filename);
      await fs.writeFile(filePath, buffer);

      avatarUrl = `/uploads/clients/${filename}`;
    }

    const client = await prisma.client.create({
      data: {
        name: name.trim(),
        email: email?.trim() || "",
        phone: phone?.trim() || null,
        altPhone: altPhone?.trim() || null,
        company: company?.trim() || null,
        website: website?.trim() || null,
        industry: industry?.trim() || null,
        status: status || "ACTIVE",
        engagement: engagement.data,
        address: address?.trim() || null,
        city: city?.trim() || null,
        state: state?.trim() || null,
        country: country?.trim() || "India",
        postalCode: postalCode?.trim() || null,
        gstin: gstin?.trim() || null,
        panNumber: panNumber?.trim() || null,
        notes: notes?.trim() || null,
        avatar: avatarUrl,
        // The company typed on the form becomes the client's first company.
        ...(company?.trim()
          ? {
              companies: {
                create: {
                  name: company.trim(),
                  website: website?.trim() || null,
                  industry: industry?.trim() || null,
                  gstin: gstin?.trim() || null,
                  panNumber: panNumber?.trim() || null,
                  address: address?.trim() || null,
                  city: city?.trim() || null,
                  state: state?.trim() || null,
                  country: country?.trim() || "India",
                  postalCode: postalCode?.trim() || null,
                  logo: avatarUrl,
                },
              },
            }
          : {}),
      },
    });

    return NextResponse.json(client);
  } catch (error: any) {
    console.error("Error creating client:", error);
    return NextResponse.json({ error: "Internal server error", details: error.message }, { status: 500 });
  }
}

const CLIENT_SORTS = {
  NEWEST: [{ createdAt: "desc" }, { id: "desc" }],
  OLDEST: [{ createdAt: "asc" }, { id: "asc" }],
  NAME_ASC: [{ name: "asc" }, { id: "asc" }],
  NAME_DESC: [{ name: "desc" }, { id: "desc" }],
} satisfies Record<string, Prisma.ClientOrderByWithRelationInput[]>;

const clientListQuery = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.string().trim().max(30).optional(),
  projects: z.enum(["ALL", "WITH_PROJECTS", "NO_PROJECTS"]).optional(),
  engagement: z.enum(["ALL", ...CLIENT_ENGAGEMENTS]).optional(),
  sort: z.enum(["NEWEST", "OLDEST", "NAME_ASC", "NAME_DESC"]).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireCan("clients", "read");
    if (!auth.ok) return auth.response;
    const session = auth.session;

    // Fetch the user's role from the database
    const user = await prisma.user.findUnique({
      where: { id: parseInt(session.user.id) },
      include: { role: true },
    });

    if (!user || !user.role) {
      return NextResponse.json({ error: "Unauthorized: No role assigned" }, { status: 401 });
    }

    const include = {
      projects: { where: { isActive: true } },
      companies: { select: { id: true, name: true }, orderBy: { name: "asc" as const } },
    };

    // Without `page` this is the full list every client picker reads.
    const pagination = parsePagination(request.nextUrl.searchParams);
    if (!pagination) {
      const clients = await prisma.client.findMany({ include, orderBy: { createdAt: "desc" } });
      return NextResponse.json(clients);
    }

    const parsed = clientListQuery.safeParse({
      search: request.nextUrl.searchParams.get("search") ?? undefined,
      status: request.nextUrl.searchParams.get("status") ?? undefined,
      engagement: request.nextUrl.searchParams.get("engagement") ?? undefined,
      projects: request.nextUrl.searchParams.get("projects") ?? undefined,
      sort: request.nextUrl.searchParams.get("sort") ?? undefined,
    });
    if (!parsed.success) return NextResponse.json({ error: "Invalid filters" }, { status: 422 });
    const { search, status, projects, sort, engagement } = parsed.data;

    const where: Prisma.ClientWhereInput = {
      ...(search
        ? {
            OR: [
              { name: { contains: search } },
              { email: { contains: search } },
              { company: { contains: search } },
              { phone: { contains: search } },
            ],
          }
        : {}),
      ...(status && status !== "ALL" ? { status } : {}),
      ...(engagement && engagement !== "ALL" ? { engagement } : {}),
      ...(projects === "WITH_PROJECTS" ? { projects: { some: { isActive: true } } } : {}),
      ...(projects === "NO_PROJECTS" ? { projects: { none: {} } } : {}),
    };

    const [clients, total, totalClients, activeProjects] = await Promise.all([
      prisma.client.findMany({
        where,
        include,
        orderBy: CLIENT_SORTS[sort ?? "NEWEST"],
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.client.count({ where }),
      // Header figures cover every client, not the current page or filter.
      prisma.client.count(),
      prisma.project.count({ where: { isActive: true, clientId: { not: null } } }),
    ]);

    return NextResponse.json({ ...paginated(clients, total, pagination), stats: { totalClients, activeProjects } });
  } catch (error) {
    console.error("Error fetching clients:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}