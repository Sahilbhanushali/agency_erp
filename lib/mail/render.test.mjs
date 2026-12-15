// Run: node --test lib/mail/render.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { TEMPLATES, templateByKey } from "./templates.ts"
import { exampleVars, misplacedBlocks, renderEmail, renderSubject, unknownVariables } from "./render.ts"

const brand = { organizationName: "itsmeDezino" }

test("every built-in template only uses variables it defines, with blocks on their own line", () => {
  for (const t of TEMPLATES) {
    assert.deepEqual(unknownVariables(t, t.subject, t.body), [], t.key)
    assert.deepEqual(misplacedBlocks(t, t.body), [], t.key)
    if (t.action) assert.ok(t.vars.some((v) => v.name === t.action.urlVar), `${t.key} action url var`)
  }
  assert.equal(new Set(TEMPLATES.map((t) => t.key)).size, TEMPLATES.length, "keys are unique")
})

test("values are escaped — a name cannot inject HTML", () => {
  const t = templateByKey("auth.welcome")
  const r = renderEmail(t, t, { name: '<img src=x onerror="alert(1)">', signInUrl: "https://erp.example.com/auth/signin" }, brand)
  assert.ok(!r.html.includes("<img src=x"))
  assert.ok(r.html.includes("&lt;img src=x"))
})

test("**bold**, paragraphs and line breaks; asterisks inside values stay literal", () => {
  const t = templateByKey("task.assigned")
  const r = renderEmail(t, { subject: t.subject, body: "Hi {{recipientName}},\n\nDo **{{taskTitle}}**\nnow" }, { recipientName: "Priya", taskTitle: "a **b** c", taskUrl: "https://x.test/t" }, brand)
  assert.match(r.html, /<p[^>]*>Hi Priya,<\/p>/)
  assert.match(r.html, /<strong>a &#42;&#42;b&#42;&#42; c<\/strong><br>now/)
})

test("the button only links to http(s) URLs", () => {
  const t = templateByKey("auth.password_reset")
  assert.ok(renderEmail(t, t, { resetUrl: "https://erp.test/reset?token=1" }, brand).html.includes('href="https://erp.test/reset?token=1"'))
  assert.ok(!renderEmail(t, t, { resetUrl: "javascript:alert(1)" }, brand).html.includes("javascript:"))
})

test("block variables are inserted as HTML; unknown and misplaced variables are reported", () => {
  const t = templateByKey("report.eod")
  const r = renderEmail(t, t, { ...exampleVars(t), report: "<table><tr><td>row</td></tr></table>" }, brand)
  assert.ok(r.html.includes("<table><tr><td>row</td></tr></table>"))
  assert.deepEqual(unknownVariables(t, "{{dateLabel}} {{salary}}"), ["salary"])
  assert.deepEqual(misplacedBlocks(t, "See {{report}} here"), ["report"])
})

test("subjects cannot carry newlines (header injection)", () => {
  assert.equal(renderSubject("Hi {{n}}", { n: "a\r\nBcc: x@evil.test" }), "Hi a Bcc: x@evil.test")
})
