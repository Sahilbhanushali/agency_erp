import type { TemplateDef } from "./templates.ts"

/**
 * Turns a template (built-in or an admin's edited copy) plus values into a finished
 * email. Pure: no database, no network — unit-tested in lib/mail/render.test.mjs.
 */

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const PLACEHOLDER = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g

/** Placeholders used in a text that the template does not define. */
export function unknownVariables(def: TemplateDef, ...texts: string[]): string[] {
  const known = new Set(def.vars.map((v) => v.name))
  const found = new Set<string>()
  for (const t of texts) for (const m of t.matchAll(PLACEHOLDER)) if (!known.has(m[1])) found.add(m[1])
  return [...found]
}

/** Block variables must sit alone on their line — otherwise HTML would land mid-paragraph. */
export function misplacedBlocks(def: TemplateDef, body: string): string[] {
  const blocks = def.vars.filter((v) => v.block).map((v) => v.name)
  const bad = new Set<string>()
  for (const line of body.split("\n")) {
    for (const m of line.matchAll(PLACEHOLDER)) {
      if (blocks.includes(m[1]) && line.trim() !== m[0]) bad.add(m[1])
    }
  }
  return [...bad]
}

type Vars = Record<string, string | number | null | undefined>

const valueOf = (vars: Vars, name: string) => {
  const v = vars[name]
  return v === null || v === undefined ? "" : String(v)
}

/** Subject: placeholders filled, newlines removed (a header cannot contain them). */
export function renderSubject(subject: string, vars: Vars): string {
  return subject.replace(PLACEHOLDER, (_, n) => valueOf(vars, n)).replace(/[\r\n]+/g, " ").trim()
}

/** Inline formatting of one escaped line: **bold**. */
const inline = (escaped: string) => escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")

/** Body text → HTML paragraphs, with values escaped and block variables inserted as HTML. */
export function renderBodyHtml(def: TemplateDef, body: string, vars: Vars): string {
  const blocks = new Set(def.vars.filter((v) => v.block).map((v) => v.name))
  const out: string[] = []
  for (const para of body.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const trimmed = para.trim()
    if (!trimmed) continue
    const only = trimmed.match(/^\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}$/)
    if (only && blocks.has(only[1])) {
      out.push(valueOf(vars, only[1]))
      continue
    }
    const html = trimmed
      .split("\n")
      .map((line) =>
        inline(
          escapeHtml(line).replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g, (_, n) =>
            blocks.has(n) ? "" : escapeHtml(valueOf(vars, n)).replace(/\*/g, "&#42;"),
          ),
        ),
      )
      .join("<br>")
    // An optional value left blank (e.g. no personal note) leaves no empty paragraph.
    if (!html.replace(/<br>|<\/?strong>|\s|“|”/g, "")) continue
    out.push(`<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#1f2937">${html}</p>`)
  }
  return out.join("\n")
}

export interface Rendered {
  subject: string
  html: string
}

/**
 * The finished email: the message inside a consistent branded frame, with the template's
 * button and a plain link underneath it (for clients that block buttons).
 */
export function renderEmail(def: TemplateDef, copy: { subject: string; body: string }, vars: Vars, brand: { organizationName: string; footer?: string }): Rendered {
  const all = { organizationName: brand.organizationName, ...vars }
  const actionUrl = def.action ? valueOf(all, def.action.urlVar) : ""
  const safeUrl = /^https?:\/\//i.test(actionUrl) ? actionUrl : ""
  const button = def.action && safeUrl
    ? `<p style="margin:22px 0 8px"><a href="${escapeHtml(safeUrl)}" style="display:inline-block;padding:11px 20px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">${escapeHtml(def.action.label)}</a></p>
<p style="margin:0 0 6px;font-size:12px;color:#6b7280;word-break:break-all">Or open: <a href="${escapeHtml(safeUrl)}" style="color:#2563eb">${escapeHtml(safeUrl)}</a></p>`
    : ""
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px">
<tr><td style="padding:18px 28px;border-bottom:1px solid #f3f4f6;font-size:13px;font-weight:700;color:#111827">${escapeHtml(brand.organizationName)}</td></tr>
<tr><td style="padding:24px 28px 20px">
${renderBodyHtml(def, copy.body, all)}
${button}
</td></tr>
<tr><td style="padding:14px 28px;border-top:1px solid #f3f4f6;font-size:11px;color:#9ca3af">${escapeHtml(brand.footer ?? `Sent automatically by ${brand.organizationName}. Replies go to the sender.`)}</td></tr>
</table></td></tr></table></body></html>`
  return { subject: renderSubject(copy.subject, all), html }
}

/** Example values for previews and test sends. */
export const exampleVars = (def: TemplateDef) => Object.fromEntries(def.vars.map((v) => [v.name, v.example]))
