// Run: npm run test:pagination (Node strips the types; no extra tooling)
import { test } from "node:test"
import assert from "node:assert/strict"
import { paginated, parsePagination } from "./pagination.ts"

const q = (s: string) => new URLSearchParams(s)

test("no page parameter means no paging, so full-list callers are unchanged", () => {
  assert.equal(parsePagination(q("")), null)
  assert.equal(parsePagination(q("pageSize=10")), null)
})

test("page and pageSize become skip and take", () => {
  assert.deepEqual(parsePagination(q("page=3&pageSize=10")), { page: 3, pageSize: 10, skip: 20, take: 10 })
})

test("pageSize defaults to 20", () => {
  assert.deepEqual(parsePagination(q("page=1")), { page: 1, pageSize: 20, skip: 0, take: 20 })
})

test("invalid or oversized values fall back to the first page of 20 instead of failing", () => {
  for (const bad of ["page=0", "page=-2", "page=abc", "page=1&pageSize=0", "page=1&pageSize=101", "page=1.5"]) {
    assert.deepEqual(parsePagination(q(bad)), { page: 1, pageSize: 20, skip: 0, take: 20 }, bad)
  }
})

test("totalPages rounds up and is never below 1", () => {
  const p = { page: 1, pageSize: 20, skip: 0, take: 20 }
  assert.equal(paginated([], 0, p).totalPages, 1)
  assert.equal(paginated([], 20, p).totalPages, 1)
  assert.equal(paginated([], 21, p).totalPages, 2)
})
