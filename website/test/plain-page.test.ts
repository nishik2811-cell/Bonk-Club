import assert from "node:assert/strict";
import { test } from "node:test";
import { plainPage } from "../lib/plain-page.ts";

test("the visit counter never sees secrets, names or groups", () => {
  const at = (p: string) => plainPage("https://x.test" + p).slice("https://x.test".length);
  assert.deepEqual(["/reset?token=abc", "/confirm?token=abc#x", "/u/asha", "/g/12", "/g/12/more?x=1", "/planner?plan=3", "/today", "/"].map(at), ["/reset", "/confirm", "/u", "/g", "/g", "/planner", "/today", "/"]);
});
