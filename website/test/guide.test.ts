import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { ANSWERS, ORDER } from "../app/guide/answers.ts";

// The guide is only any use while it's true, so a button that's renamed has to be renamed there too.
test("every button the guide names is really there", () => {
  const read = (files: string[]) => files.map((f) => readFileSync(f, "utf8")).join("\n").replaceAll("&apos;", "'");
  const site = read(globSync("app/**/*.tsx").filter((f) => !f.startsWith("app/guide"))), cat = read(["../notch/notch.html", "../notch/app-parts.js"]);
  for (const [place, { answers }] of Object.entries(ANSWERS)) for (const [ask, ...steps] of answers) {
    assert.ok(steps.length, ask);
    for (const step of steps) { const bits = step.split("*"); assert.ok(bits.length % 2, step); for (const [i, name] of bits.entries()) if (i % 2) assert.ok(site.includes(name) || (place === "cat" && cat.includes(name)), `“${name}” in “${ask}”`); }
  }
});
test("every page is in the guide once", () => assert.deepEqual(ORDER.flatMap(([, p]) => p).sort(), Object.keys(ANSWERS).sort()));
