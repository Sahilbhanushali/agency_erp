import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { requireCan } from "@/lib/api-auth"
import { logAuditAction } from "@/lib/audit"
import { sendTemplate } from "@/lib/mail/send"
import { PayrollService } from "@/lib/payroll/payroll-service"
import { PayrollPdfGenerator } from "@/lib/payroll/pdf-generator"
import { resolveTemplateForPayslip } from "@/lib/payroll/payslip-template"
import { clientIp } from "@/lib/rate-limit"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]

const Body = z.object({
  /** Render with a specific payslip template instead of the default. */
  templateId: z.string().trim().min(1).optional(),
  /** Override the recipient. Defaults to the employee's own address. */
  to: z.string().trim().email().optional(),
  cc: z.array(z.string().trim().email()).max(10).optional(),
  message: z.string().trim().max(2000).optional(),
})

const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * Email one payslip to the employee, with the PDF attached.
 *
 * The PDF is generated here from the same service the download route uses, so the
 * attachment is byte-for-byte what the employee would get from the dashboard — there is
 * no second rendering path to drift out of step.
 *
 * Sending is recorded: the payslip is marked published and an audit entry is written.
 * Payslips are personal financial records, so who sent one and when has to be answerable
 * later.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireCan("payroll", "update")
  if (!auth.ok) return auth.response

  const { id } = await params

  const parsed = Body.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 422 },
    )
  }

  try {
    const payslip = await prisma.payslip.findUnique({
      where: { id },
      select: {
        id: true,
        month: true,
        year: true,
        netSalary: true,
        status: true,
        user: { select: { id: true, name: true, email: true } },
      },
    })
    if (!payslip) return NextResponse.json({ error: "Not found" }, { status: 404 })

    // A payslip on hold is one somebody has deliberately stopped. Mailing it would
    // undo that decision silently.
    if (payslip.status === "ON_HOLD") {
      return NextResponse.json(
        { error: "This payslip is on hold. Release it before sending." },
        { status: 409 },
      )
    }

    const to = parsed.data.to ?? payslip.user.email
    if (!to) {
      return NextResponse.json(
        { error: `${payslip.user.name ?? "This employee"} has no email address on record.` },
        { status: 422 },
      )
    }

    // Same generator the download uses; `true` because the sender already holds
    // payroll:update, which is strictly more than the read this needs.
    const data = await PayrollService.getPayslipForPdf(id, Number(auth.userId), true)
    const template = await resolveTemplateForPayslip(id, parsed.data.templateId)
    const pdf = PayrollPdfGenerator.generatePayslipPdf({ ...data, template })

    const period = `${MONTHS[payslip.month - 1] ?? payslip.month} ${payslip.year}`
    const safeName = (payslip.user.name || "Employee").replace(/[^a-zA-Z0-9_-]/g, "_")
    const filename = `Payslip_${safeName}_${period.replace(/\s+/g, "_")}.pdf`

    // Wording: Settings → Email → "Payslip"; the PDF is attached by the app.
    const result = await sendTemplate({
      key: "payroll.payslip",
      to: [{ email: to, name: payslip.user.name }],
      cc: parsed.data.cc,
      actorId: auth.userId,
      entity: { type: "Payslip", id },
      attachments: [{ filename, content: Buffer.from(pdf), contentType: "application/pdf" }],
      vars: { period, netPay: rupees(payslip.netSalary), note: parsed.data.message ?? "" },
    })
    if (!result.sent) throw new Error(result.skipped ? "The payslip email is turned off in Settings → Email" : result.errors[0] ?? "No working mailbox")

    await prisma.payslip.update({ where: { id }, data: { isPublished: true } })

    await logAuditAction({
      userId: String(auth.userId),
      action: "UPDATE",
      entityType: "Payslip",
      entityId: id,
      newValues: JSON.stringify({ emailedTo: to, cc: parsed.data.cc ?? [], period }),
      ipAddress: clientIp(request.headers) || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    })

    return NextResponse.json({ sent: true, to, cc: parsed.data.cc ?? [], period })
  } catch (error) {
    console.error("[payslips/send] failed:", error)
    // Email configuration problems are the common cause and the message is useful.
    const message = error instanceof Error ? error.message : "Could not send the payslip"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
