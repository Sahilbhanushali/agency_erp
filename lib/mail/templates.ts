/**
 * Every email the app sends, defined once. Organization Settings → Email lets an admin
 * edit the subject and body of any of these (stored in `email_templates`); the
 * definitions here are the defaults and the contract: which variables exist, what they
 * mean, and an example for previews.
 *
 * Body format (what admins edit): plain text. A blank line starts a new paragraph,
 * **double asterisks** make bold, and {{variable}} inserts a value (always escaped).
 * Variables marked `block` are built by the app (tables, lists) and must sit on a line of
 * their own. The button under the message comes from `action` and is not edited.
 *
 * Pure and import-free so it can be unit-tested (lib/mail/render.test.mjs).
 */

export interface TemplateVar {
  name: string
  description: string
  example: string
  /** App-built HTML (a table, a list). Placed on its own line; never escaped. */
  block?: boolean
}

export interface TemplateDef {
  key: string
  category: "Account" | "Tasks" | "Posts & approvals" | "Projects" | "Clients" | "Reports" | "HR & finance"
  name: string
  /** When it is sent and to whom — shown in settings. */
  when: string
  vars: TemplateVar[]
  subject: string
  body: string
  /** The call-to-action button: its label and the variable holding the URL. */
  action?: { label: string; urlVar: string }
}

const v = (name: string, description: string, example: string, block = false): TemplateVar => ({ name, description, example, ...(block ? { block } : {}) })

const RECIPIENT = v("recipientName", "First name of the person receiving it", "Priya")
const ORG = v("organizationName", "Your organization's name", "itsmeDezino")
const POST = [v("postTitle", "Post title", "Diwali carousel — Day 1"), v("projectName", "Project", "Acme Foods — Monthly Social"), v("postUrl", "Link to the post", "https://erp.example.com/dashboard/projects/posts/abc")]
const TASK = [v("taskTitle", "Task title", "Prepare Instagram captions"), v("taskUrl", "Link to the task", "https://erp.example.com/dashboard/tasks?task=abc")]

export const TEMPLATES: TemplateDef[] = [
  // ── Account ──────────────────────────────────────────────────────────────
  {
    key: "auth.invite",
    category: "Account",
    name: "Invitation to join",
    when: "A new user is created with “send invite”. Sent to the new user.",
    vars: [v("name", "New user's name", "Priya Shah"), v("email", "Their login email", "priya@example.com"), v("role", "Role they were given", "Designer"), v("setupUrl", "Password set-up link", "https://erp.example.com/auth/setup-password?token=…"), v("expiresIn", "How long the link works", "48 hours"), ORG],
    subject: "You're invited to {{organizationName}} as {{role}}",
    body: "Hi {{name}},\n\nAn account has been created for you on the {{organizationName}} workspace with the role **{{role}}**. Your login is {{email}}.\n\nSet your password to activate it. The link works for {{expiresIn}}.",
    action: { label: "Set up your password", urlVar: "setupUrl" },
  },
  {
    key: "auth.welcome",
    category: "Account",
    name: "Welcome (account activated)",
    when: "A user finishes setting their password. Sent to that user.",
    vars: [v("name", "User's name", "Priya Shah"), v("signInUrl", "Sign-in page", "https://erp.example.com/auth/signin"), ORG],
    subject: "Welcome to {{organizationName}}",
    body: "Hi {{name}},\n\nYour account is active. You can sign in any time to see your tasks, posts and approvals.",
    action: { label: "Sign in", urlVar: "signInUrl" },
  },
  {
    key: "auth.password_reset",
    category: "Account",
    name: "Password reset",
    when: "Someone uses “Forgot password”. Sent to that account's email.",
    vars: [v("resetUrl", "Reset link", "https://erp.example.com/auth/reset-password?token=…"), v("expiresIn", "How long the link works", "1 hour"), ORG],
    subject: "Reset your {{organizationName}} password",
    body: "We received a request to reset the password for your account.\n\nThe link works for {{expiresIn}}. If you didn't ask for this, ignore this email — your password stays the same.",
    action: { label: "Choose a new password", urlVar: "resetUrl" },
  },

  // ── Tasks ────────────────────────────────────────────────────────────────
  {
    key: "task.assigned",
    category: "Tasks",
    name: "Task assigned",
    when: "Someone is assigned or handed a task. Sent to the new assignee (not to whoever assigned it).",
    vars: [RECIPIENT, ...TASK, v("dueDate", "Due date", "12 Dec 2026"), v("priority", "Priority", "High"), v("assignedBy", "Who assigned it", "Rahul")],
    subject: "New task: {{taskTitle}}",
    body: "Hi {{recipientName}},\n\n{{assignedBy}} assigned you **{{taskTitle}}**.\n\nDue: {{dueDate}} · Priority: {{priority}}\n\nIt also appears in My Day on the date it is due.",
    action: { label: "Open the task", urlVar: "taskUrl" },
  },
  {
    key: "task.status_changed",
    category: "Tasks",
    name: "Task status changed",
    when: "A task moves to another status. Sent to its other assignees and its creator.",
    vars: [RECIPIENT, ...TASK, v("fromStatus", "Previous status", "In progress"), v("toStatus", "New status", "Blocked"), v("changedBy", "Who changed it", "Rahul")],
    subject: "{{taskTitle}} is now {{toStatus}}",
    body: "Hi {{recipientName}},\n\n{{changedBy}} moved **{{taskTitle}}** from {{fromStatus}} to **{{toStatus}}**.",
    action: { label: "Open the task", urlVar: "taskUrl" },
  },
  {
    key: "task.overdue",
    category: "Tasks",
    name: "Task overdue reminder",
    when: "Daily reminder job, for open tasks past their due date. Sent to assignees and the creator.",
    vars: [RECIPIENT, ...TASK, v("dueDate", "Due date", "9 Dec 2026"), v("daysOverdue", "Days overdue", "3")],
    subject: "Overdue: {{taskTitle}}",
    body: "Hi {{recipientName}},\n\n**{{taskTitle}}** was due on {{dueDate}} and is {{daysOverdue}} day(s) overdue.\n\nPlease finish it or update its due date so the plan stays accurate.",
    action: { label: "Open the task", urlVar: "taskUrl" },
  },

  // ── Posts & approvals ────────────────────────────────────────────────────
  {
    key: "post.submitted",
    category: "Posts & approvals",
    name: "Post waiting for approval",
    when: "A post is submitted or resubmitted for internal approval. Sent to the project manager.",
    vars: [RECIPIENT, ...POST, v("actorName", "Who submitted it", "Priya")],
    subject: "Approval needed: {{postTitle}}",
    body: "Hi {{recipientName}},\n\n{{actorName}} submitted **{{postTitle}}** ({{projectName}}) for approval.",
    action: { label: "Review the post", urlVar: "postUrl" },
  },
  {
    key: "post.approved",
    category: "Posts & approvals",
    name: "Post approved",
    when: "A post is approved internally. Sent to its creator and assignees.",
    vars: [RECIPIENT, ...POST, v("actorName", "Who approved it", "Rahul"), v("nextStep", "What happens next", "It now goes to the client for approval.")],
    subject: "Approved: {{postTitle}}",
    body: "Hi {{recipientName}},\n\n{{actorName}} approved **{{postTitle}}** ({{projectName}}). {{nextStep}}",
    action: { label: "Open the post", urlVar: "postUrl" },
  },
  {
    key: "post.changes_requested",
    category: "Posts & approvals",
    name: "Changes requested",
    when: "A reviewer asks for changes. Sent to the post's creator and assignees.",
    vars: [RECIPIENT, ...POST, v("actorName", "Reviewer", "Rahul"), v("reason", "What needs to change", "Make the logo bigger and use the festive palette.")],
    subject: "Changes requested: {{postTitle}}",
    body: "Hi {{recipientName}},\n\n{{actorName}} asked for changes on **{{postTitle}}** ({{projectName}}):\n\n“{{reason}}”\n\nUpdate the post and resubmit it when ready.",
    action: { label: "Open the post", urlVar: "postUrl" },
  },
  {
    key: "post.rejected",
    category: "Posts & approvals",
    name: "Post rejected",
    when: "A reviewer rejects a post. Sent to its creator and assignees.",
    vars: [RECIPIENT, ...POST, v("actorName", "Reviewer", "Rahul"), v("reason", "Reason", "Off-brief for this month.")],
    subject: "Rejected: {{postTitle}}",
    body: "Hi {{recipientName}},\n\n{{actorName}} rejected **{{postTitle}}** ({{projectName}}).\n\n“{{reason}}”",
    action: { label: "Open the post", urlVar: "postUrl" },
  },
  {
    key: "post.client_approved",
    category: "Posts & approvals",
    name: "Client approved",
    when: "The client approves a post on the review link. Sent to the team and the project manager.",
    vars: [RECIPIENT, ...POST, v("actorName", "Client contact", "Anita (Acme Foods)")],
    subject: "Client approved: {{postTitle}}",
    body: "Hi {{recipientName}},\n\n{{actorName}} approved **{{postTitle}}** ({{projectName}}). It's ready to schedule.",
    action: { label: "Schedule it", urlVar: "postUrl" },
  },
  {
    key: "post.client_changes_requested",
    category: "Posts & approvals",
    name: "Client requested changes",
    when: "The client asks for changes on the review link. Sent to the team and the project manager.",
    vars: [RECIPIENT, ...POST, v("actorName", "Client contact", "Anita (Acme Foods)"), v("reason", "Client's feedback", "Please use the new product shot.")],
    subject: "Client feedback: {{postTitle}}",
    body: "Hi {{recipientName}},\n\n{{actorName}} asked for changes on **{{postTitle}}** ({{projectName}}):\n\n“{{reason}}”",
    action: { label: "Open the post", urlVar: "postUrl" },
  },
  {
    key: "post.scheduled",
    category: "Posts & approvals",
    name: "Post scheduled",
    when: "A post is scheduled or rescheduled. Sent to the team and the project manager.",
    vars: [RECIPIENT, ...POST, v("actorName", "Who scheduled it", "Rahul"), v("publishDate", "Publish date and time", "21 Dec 2026, 10:30")],
    subject: "Scheduled: {{postTitle}} — {{publishDate}}",
    body: "Hi {{recipientName}},\n\n{{actorName}} scheduled **{{postTitle}}** ({{projectName}}) to publish on **{{publishDate}}**.",
    action: { label: "Open the post", urlVar: "postUrl" },
  },
  {
    key: "post.published",
    category: "Posts & approvals",
    name: "Post published",
    when: "A post is marked published. Sent to the team and the project manager.",
    vars: [RECIPIENT, ...POST, v("actorName", "Who published it", "Rahul")],
    subject: "Published: {{postTitle}}",
    body: "Hi {{recipientName}},\n\n**{{postTitle}}** ({{projectName}}) is live. Published by {{actorName}}.",
    action: { label: "Open the post", urlVar: "postUrl" },
  },
  {
    key: "post.assigned",
    category: "Posts & approvals",
    name: "Post assigned",
    when: "Someone is assigned to work on a post. Sent to the new assignee.",
    vars: [RECIPIENT, ...POST, v("assignedBy", "Who assigned it", "Rahul"), v("dueDate", "Design due date", "18 Dec 2026")],
    subject: "New post to work on: {{postTitle}}",
    body: "Hi {{recipientName}},\n\n{{assignedBy}} assigned you **{{postTitle}}** ({{projectName}}). Design due: {{dueDate}}.",
    action: { label: "Open the post", urlVar: "postUrl" },
  },

  {
    key: "post.comment",
    category: "Posts & approvals",
    name: "New comment on a post",
    when: "Someone comments on a post. Sent to its creator, assignees and the project manager (not the commenter).",
    vars: [RECIPIENT, ...POST, v("commentBy", "Who commented", "Rahul"), v("comment", "The comment", "Can we try a warmer background?")],
    subject: "{{commentBy}} commented on {{postTitle}}",
    body: "Hi {{recipientName}},\n\n{{commentBy}} commented on **{{postTitle}}** ({{projectName}}):\n\n“{{comment}}”",
    action: { label: "Reply on the post", urlVar: "postUrl" },
  },

  // ── Projects ─────────────────────────────────────────────────────────────
  {
    key: "project.assigned",
    category: "Projects",
    name: "Added to a project",
    when: "Someone is added to a project's team. Sent to that person.",
    vars: [RECIPIENT, v("projectName", "Project", "Acme Foods — Monthly Social"), v("clientName", "Client", "Acme Foods"), v("assignedBy", "Who added them", "Rahul"), v("projectUrl", "Link to the project", "https://erp.example.com/dashboard/projects/abc")],
    subject: "You've been added to {{projectName}}",
    body: "Hi {{recipientName}},\n\n{{assignedBy}} added you to **{{projectName}}** for {{clientName}}.",
    action: { label: "Open the project", urlVar: "projectUrl" },
  },

  // ── Clients ──────────────────────────────────────────────────────────────
  {
    key: "client.review_link",
    category: "Clients",
    name: "Content ready for client review",
    when: "An Export Link is created or its password is reset with “email the client”. Sent to the client.",
    vars: [v("clientName", "Client contact", "Anita"), v("projectName", "Project", "Acme Foods — Monthly Social"), v("period", "Month covered, if any", "December 2026"), v("reviewUrl", "The review link", "https://erp.example.com/share/abc"), v("password", "Password for the link", "K7p-29xQ"), v("linkExpires", "When the link expires", "31 Dec 2026"), v("passwordExpires", "When the password expires", "31 Dec 2026"), ORG],
    subject: "{{projectName}} {{period}} — content ready for your review",
    body: "Dear {{clientName}},\n\nYour {{period}} content for **{{projectName}}** is ready for review. Open the link and enter this password:\n\n**{{password}}**\n\nThe link works until {{linkExpires}}; the password until {{passwordExpires}}. You can approve each post or ask for changes right there.\n\nRegards,\n{{organizationName}}",
    action: { label: "Review the content", urlVar: "reviewUrl" },
  },
  {
    key: "contract.renewal_reminder",
    category: "Clients",
    name: "Contract renewal reminder",
    when: "Someone sends a renewal reminder from a contract. Sent to the client.",
    vars: [v("clientName", "Client contact", "Anita"), v("contractTitle", "Contract", "Social media retainer"), v("contractNumber", "Contract number", "CT-2026-014"), v("renewalDate", "Renewal date", "31 January 2027"), v("timeLeft", "Time until renewal", "19 days remaining"), v("value", "Contract value", "INR 1,20,000 per MONTHLY"), ORG],
    subject: "Renewal reminder — {{contractTitle}}",
    body: "Dear {{clientName}},\n\nThis is a reminder that your agreement **{{contractTitle}}** ({{contractNumber}}) is due for renewal on **{{renewalDate}}** — {{timeLeft}}.\n\nCurrent terms: {{value}}.\n\nReply to this email if you'd like to discuss the renewal or any changes.\n\nRegards,\n{{organizationName}}",
  },

  // ── HR & finance ─────────────────────────────────────────────────────────
  {
    key: "payroll.payslip",
    category: "HR & finance",
    name: "Payslip",
    when: "HR sends a payslip from Payroll. Sent to the employee, with the PDF attached.",
    vars: [RECIPIENT, v("period", "Pay period", "November 2026"), v("netPay", "Net pay", "₹48,250"), v("note", "Optional note from HR", "Includes your Diwali bonus.")],
    subject: "Payslip for {{period}}",
    body: "Hi {{recipientName}},\n\nYour payslip for **{{period}}** is attached as a PDF. Net pay: **{{netPay}}**.\n\n{{note}}\n\nThis payslip is confidential. If anything looks wrong, reply to this email.",
  },

  // ── Reports ──────────────────────────────────────────────────────────────
  {
    key: "report.eod",
    category: "Reports",
    name: "Daily work report",
    when: "End-of-day job. Sent to people with “Receive EOD report”.",
    vars: [v("dateLabel", "Report date", "Fri, 11 Dec 2026"), v("summary", "One-line summary", "18 of 24 done · 2 blocked"), v("report", "The report table (built by the app)", "<table>…</table>", true)],
    subject: "Daily work report — {{dateLabel}}",
    body: "Here is today's work across the team: {{summary}}.\n\n{{report}}",
  },
  {
    key: "report.project_status",
    category: "Reports",
    name: "Project status report",
    when: "Daily job. Each project's manager gets their own projects; team leads get theirs when turned on; addresses chosen in Scheduled jobs get every project. Team members are never sent it.",
    vars: [
      RECIPIENT,
      v("dateLabel", "Report date", "Fri, 11 Dec 2026"),
      v("summary", "One-line summary", "6 projects · 2 delayed · 4 on time"),
      v("report", "The project tables (built by the app)", "<table>…</table>", true),
    ],
    subject: "Project status — {{dateLabel}}",
    body: "Hi {{recipientName}},\n\nHere is where your projects stand today: {{summary}}.\n\n{{report}}\n\nOpen the dashboard to see the posts behind these numbers.",
  },
]

export const TEMPLATE_KEYS = TEMPLATES.map((t) => t.key)
export const templateByKey = (key: string) => TEMPLATES.find((t) => t.key === key)
