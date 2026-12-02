import { type NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCan, requireSession } from "@/lib/api-auth";
import { paginated, parsePagination } from "@/lib/pagination";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireCan("hrms", "read");
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const department = searchParams.get("department");
    const status = searchParams.get("status");
    const search = searchParams.get("search")?.toLowerCase().trim();

    const where: any = {};
    if (department && department !== "ALL") where.department = department;
    if (status && status !== "ALL") where.status = status;
    if (search) {
      where.OR = [
        { title: { contains: search } },
        { code: { contains: search } },
        { department: { contains: search } },
      ];
    }

    const pagination = parsePagination(searchParams);
    const findJobs = () => prisma.hrmsJobOpening.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
      include: {
        hiringManager: { select: { id: true, name: true, email: true, avatar: true } },
        recruiter: { select: { id: true, name: true, email: true, avatar: true } },
        _count: {
          select: {
            applications: true,
            interviews: true,
            offers: true,
          },
        },
      },
    });

    if (!pagination) return NextResponse.json(await findJobs());
    const [jobs, total, departmentRows] = await Promise.all([
      findJobs(),
      prisma.hrmsJobOpening.count({ where }),
      // The department filter offers every department, not just the ones on this page.
      prisma.hrmsJobOpening.findMany({ distinct: ["department"], select: { department: true }, orderBy: { department: "asc" } }),
    ]);
    return NextResponse.json({
      ...paginated(jobs, total, pagination),
      departments: departmentRows.map((d) => d.department).filter(Boolean),
    });
  } catch (error) {
    console.error("Fetch jobs error:", error);
    return NextResponse.json({ error: "Failed to fetch jobs" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCan("hrms", "create");
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const {
      title,
      code,
      department,
      location,
      employmentType,
      openingsCount,
      experienceMin,
      experienceMax,
      salaryMin,
      salaryMax,
      currency,
      description,
      requirements,
      benefits,
      hiringManagerId,
      recruiterId,
      targetDate,
      status,
    } = body;

    if (!title || !department || !location) {
      return NextResponse.json(
        { error: "Title, department, and location are required" },
        { status: 400 }
      );
    }

    // Generate unique code if not provided
    const finalCode =
      code?.trim() ||
      `JOB-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;

    const job = await prisma.hrmsJobOpening.create({
      data: {
        title: title.trim(),
        code: finalCode,
        department: department.trim(),
        location: location.trim(),
        employmentType: employmentType || "FULL_TIME",
        status: status || "ACTIVE",
        openingsCount: openingsCount ? Number(openingsCount) : 1,
        experienceMin: experienceMin ? Number(experienceMin) : 0,
        experienceMax: experienceMax ? Number(experienceMax) : null,
        salaryMin: salaryMin ? Number(salaryMin) : null,
        salaryMax: salaryMax ? Number(salaryMax) : null,
        currency: currency || "INR",
        description,
        requirements,
        benefits,
        hiringManagerId: hiringManagerId ? Number(hiringManagerId) : null,
        recruiterId: recruiterId ? Number(recruiterId) : null,
        targetDate: targetDate ? new Date(targetDate) : null,
      },
    });

    return NextResponse.json(job, { status: 201 });
  } catch (error: any) {
    console.error("Create job error:", error);
    return NextResponse.json({ error: error.message || "Failed to create job" }, { status: 500 });
  }
}
