import assert from "node:assert/strict";
import { test } from "node:test";
import { unblocked } from "../lib/db.ts";

test("what the database cancels to end a deadlock is tried again, a few times, and nothing else is", async () => {
  const failing = (times: number, code: string) => { let n = 0; return { run: async () => { if (++n <= times) throw Object.assign(new Error(code), { code }); return "rows"; }, tries: () => n }; };
  const once = failing(1, "40P01"), always = failing(9, "40P01"), other = failing(1, "23505");
  assert.equal(await unblocked(once.run), "rows"); assert.equal(once.tries(), 2);
  await assert.rejects(unblocked(always.run), { code: "40P01" }); assert.equal(always.tries(), 3);
  await assert.rejects(unblocked(other.run), { code: "23505" }); assert.equal(other.tries(), 1);
});
