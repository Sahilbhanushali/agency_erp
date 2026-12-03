// Run: node --test lib/drive-link.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { parseDriveLink } from "./drive-link.ts"

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"

test("drive file links in every common shape", () => {
  for (const url of [
    `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
    `https://drive.google.com/file/d/${ID}/view?usp=drive_link`,
    `https://drive.google.com/file/d/${ID}/edit`,
    `https://drive.google.com/file/u/1/d/${ID}/view`,
    `https://drive.google.com/open?id=${ID}`,
    `https://drive.google.com/uc?id=${ID}&export=download`,
    `https://drive.usercontent.google.com/download?id=${ID}&export=download`,
  ]) {
    const d = parseDriveLink(url)
    assert.ok(d, url)
    assert.equal(d.kind, "file")
    assert.equal(d.id, ID)
    assert.equal(d.previewUrl, `https://drive.google.com/file/d/${ID}/preview`)
    assert.equal(d.thumbnailUrl, `https://drive.google.com/thumbnail?id=${ID}&sz=w1000`)
    assert.equal(d.openUrl, url)
  }
})

test("resource keys are carried onto preview and thumbnail", () => {
  const d = parseDriveLink(`https://drive.google.com/file/d/${ID}/view?usp=sharing&resourcekey=0-abc_DEF`)
  assert.equal(d.previewUrl, `https://drive.google.com/file/d/${ID}/preview?resourcekey=0-abc_DEF`)
  assert.equal(d.thumbnailUrl, `https://drive.google.com/thumbnail?id=${ID}&sz=w1000&resourcekey=0-abc_DEF`)
})

test("docs, slides and sheets", () => {
  assert.deepEqual(
    [
      parseDriveLink(`https://docs.google.com/document/d/${ID}/edit?usp=sharing`),
      parseDriveLink(`https://docs.google.com/presentation/d/${ID}/edit#slide=id.p`),
      parseDriveLink(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`),
    ].map((d) => [d.kind, d.previewUrl]),
    [
      ["document", `https://docs.google.com/document/d/${ID}/preview`],
      ["presentation", `https://docs.google.com/presentation/d/${ID}/preview`],
      ["spreadsheet", `https://docs.google.com/spreadsheets/d/${ID}/preview`],
    ],
  )
})

test("folders embed as a grid and have no thumbnail", () => {
  const d = parseDriveLink(`https://drive.google.com/drive/u/0/folders/${ID}?usp=sharing`)
  assert.equal(d.kind, "folder")
  assert.equal(d.previewUrl, `https://drive.google.com/embeddedfolderview?id=${ID}#grid`)
  assert.equal(d.thumbnailUrl, null)
})

test("published-to-web and forms", () => {
  assert.equal(parseDriveLink(`https://docs.google.com/presentation/d/e/2PACX-${ID}/pub`).previewUrl, `https://docs.google.com/presentation/d/e/2PACX-${ID}/embed`)
  assert.equal(parseDriveLink(`https://docs.google.com/forms/d/${ID}/viewform`).previewUrl, `https://docs.google.com/forms/d/${ID}/viewform?embedded=true`)
})

test("non-Drive links and junk are not treated as Drive", () => {
  for (const url of ["https://www.dropbox.com/s/abc/file.png", "https://example.com/file/d/123/view", "not a url", "", null, `https://evil.com/?x=drive.google.com/file/d/${ID}`]) {
    assert.equal(parseDriveLink(url), null, String(url))
  }
})
