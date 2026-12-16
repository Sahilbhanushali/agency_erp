// Run: npm run test:influencers (Node strips the types; no extra tooling)
import { test } from "node:test"
import assert from "node:assert/strict"
import { googleSheetCsvUrl, handleFromInstagram, parseCsv, parseFollowers, parseInfluencerSheet, readBudgetCell } from "./import.ts"

test("CSV: quotes, commas and newlines inside fields", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","line1\nline2"\n"say ""hi""",z\n'), [["a", "b"], ["x, y", "line1\nline2"], ['say "hi"', "z"]])
})

test("followers: k / M / lakh and junk", () => {
  assert.equal(parseFollowers("54.8k"), 54_800)
  assert.equal(parseFollowers("1.2M"), 1_200_000)
  assert.equal(parseFollowers("3 lakh"), 300_000)
  assert.equal(parseFollowers("12,345"), 12_345)
  assert.equal(parseFollowers("-"), null)
  assert.equal(parseFollowers("lots"), null)
})

test("instagram handle from links and @names", () => {
  assert.equal(handleFromInstagram("https://www.instagram.com/Some.Name_/?igsh=abc"), "some.name_")
  assert.equal(handleFromInstagram("@creator99"), "creator99")
  assert.equal(handleFromInstagram("https://www.instagram.com/reel/xyz/"), null)
  assert.equal(handleFromInstagram("-"), null)
})

test("budget column: status, rate, typos", () => {
  assert.deepEqual(readBudgetCell("Not Approcahed yet"), { status: "NOT_APPROACHED", rateNote: null })
  assert.deepEqual(readBudgetCell("no Response"), { status: "NO_RESPONSE", rateNote: null })
  assert.equal(readBudgetCell("12K For Full day").rateNote, "12K For Full day")
  assert.equal(readBudgetCell("In Talks 14/4/2026 Ask 13k").status, "IN_TALKS")
  assert.deepEqual(readBudgetCell("High Follower segment"), { status: null, rateNote: null })
})

test("a sheet like the agency's: blank name header, junk cells kept as notes", () => {
  const csv = [
    "    ,Followers,INSTAGRAM LINK,Phone no.,Location,Email,Content Category / Niche,Potential to be in Real estate reel,Budget",
    'Asha Rao,54.8k,https://www.instagram.com/asha.rao/,98200 00000,Mumbai,ASHA@Example.com,Beauty | Lifestyle,YES,"12K For Full day"',
    "Dev,9k,,,whatsapp - 9000000000,-,,may ask too much,No Response",
    ",,,,,,,,",
    ",,,,,,,,High Follower segment",
  ].join("\n")
  const { rows } = parseInfluencerSheet(csv)
  assert.equal(rows.length, 3, "fully blank rows are dropped")
  const [a, b, c] = rows
  assert.equal(a.row?.handle, "asha.rao")
  assert.equal(a.row?.followers, 54_800)
  assert.equal(a.row?.email, "asha@example.com")
  assert.equal(a.row?.phone, "9820000000")
  assert.equal(a.row?.realEstateFit, "YES")
  assert.equal(a.row?.status, "IN_TALKS")
  assert.equal(b.row?.location, null, "a phone number in the location column is not a place")
  assert.match(b.row?.notes ?? "", /whatsapp - 9000000000/)
  assert.match(b.row?.notes ?? "", /may ask too much/)
  assert.equal(b.row?.status, "NO_RESPONSE")
  assert.equal(c.row, null)
  assert.ok(c.error)
})

test("only Google Sheets links are fetched", () => {
  assert.equal(
    googleSheetCsvUrl("https://docs.google.com/spreadsheets/d/1Nh_zTs3C7D7ZVwgpgXPnvZYHgy7K1zQltPDoTaqmgX8/edit?gid=0#gid=0"),
    "https://docs.google.com/spreadsheets/d/1Nh_zTs3C7D7ZVwgpgXPnvZYHgy7K1zQltPDoTaqmgX8/export?format=csv&gid=0",
  )
  assert.equal(googleSheetCsvUrl("https://evil.example/spreadsheets/d/1Nh_zTs3C7D7ZVwgpgXPnvZYHgy7K1zQltPDoTaqmgX8"), null)
  assert.equal(googleSheetCsvUrl("http://docs.google.com/spreadsheets/d/1Nh_zTs3C7D7ZVwgpgXPnvZYHgy7K1zQltPDoTaqmgX8"), null)
  assert.equal(googleSheetCsvUrl("http://169.254.169.254/"), null)
})
