import { type NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/api-auth";
import { logAuditAction } from "@/lib/audit";
import { sendTemplate } from "@/lib/mail/send";
import { clientIp } from "@/lib/rate-limit"

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCan("contracts", "create");
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const contract = await prisma.contract.findUnique({
      where: { id },
      include: {
        client: true,
        project: { select: { name: true } },
      },
    });

    if (!contract) {
      return NextResponse.json({ error: "Contract not found" }, { status: 404 });
    }

    if (!contract.client?.email) {
      return NextResponse.json(
        { error: "Client does not have an active email address registered" },
        { status: 400 }
      );
    }

    // Determine days until renewal
    const targetDate = contract.renewalDate || contract.endDate;
    const daysLeft = targetDate
      ? Math.ceil((new Date(targetDate).getTime() - Date.now()) / (1000 * 3600 * 24))
      : 30;

    const renewalDateFormatted = targetDate
      ? new Date(targetDate).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : "Upcoming";

    // Wording: Settings → Email → "Contract renewal reminder". Sent from the person's own
    // mailbox when they have one, so the client's reply reaches them.
    const result = await sendTemplate({
      key: "contract.renewal_reminder",
      to: [{ email: contract.client.email, name: contract.client.name }],
      actorId: auth.userId,
      entity: { type: "Contract", id },
      vars: {
        clientName: contract.client.name,
        contractTitle: contract.title,
        contractNumber: contract.contractNumber || contract.id,
        renewalDate: renewalDateFormatted,
        timeLeft: daysLeft > 0 ? `${daysLeft} days remaining` : "renewal is due",
        value: `${contract.currency} ${Number(contract.value).toLocaleString("en-IN")} per ${contract.billingCycle}${contract.retainerHours ? ` · ${contract.retainerHours} retainer hours` : ""}`,
      },
    });
    if (!result.sent) {
      return NextResponse.json({ error: result.skipped ? "This email is turned off in Settings → Email." : `The reminder could not be emailed: ${result.errors[0] ?? "no working mailbox"}` }, { status: 502 });
    }

    await prisma.contract.update({
      where: { id },
      data: {
        reminderSent: true,
        lastReminderAt: new Date(),
        status: contract.status === "ACTIVE" && daysLeft <= 30 ? "EXPIRING_SOON" : contract.status,
      },
    });

    await logAuditAction({
      userId: String(auth.userId),
      action: "UPDATE",
      entityType: "Contract",
      entityId: id,
      newValues: JSON.stringify({
        action: "renewal_reminder_dispatched",
        recipient: contract.client.email,
        daysLeft,
      }),
      ipAddress: clientIp(request.headers) || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    });

    return NextResponse.json({
      success: true,
      message: `Renewal notice successfully sent to ${contract.client.email}`,
    });
  } catch (error: any) {
    console.error("[contracts] reminder failed:", error);
    return NextResponse.json(
      { error: error.message || "Failed to dispatch renewal reminder" },
      { status: 500 }
    );
  }
}
