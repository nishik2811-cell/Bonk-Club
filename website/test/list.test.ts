import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import * as c from "../lib/calendar.ts";
import { localDb, type Query } from "../lib/db.ts";
import * as l from "../lib/list.ts";

let q: Query, sent: any[] = [], reply = "", status = 200; const real = globalThis.fetch, says = console.error, T = "2026-12-30";
before(async () => {
  q = await localDb(); process.env.NVIDIA_API_KEY = "nv"; console.error = () => {};
  globalThis.fetch = (async (_: any, o: any) => { sent.push(JSON.parse(o.body)); return Response.json({ choices: [{ message: { content: reply } }] }, { status }); }) as any;
});
after(() => { globalThis.fetch = real; console.error = says; });
let n = 0; const person = async () => String((await q("insert into users (name, email, email_verified_at) values ('L', $1, now()) returning id", [`l${++n}@example.com`]))[0].id);
const item = (name: string, day: unknown, month: unknown, more = {}) => ({ name, day, month, year: null, time: null, remind: null, ...more }), row = (title: string, day: string | null, at: string | null = null, remind: number | null = null): c.Row => ({ title, day, at, remind });

test("a date without a year is the next one to come, and one that can't be is left empty", () => {
  assert.equal(l.dateOf(4, 1, null, T), "2027-01-04"); assert.equal(l.dateOf(30, 12, null, T), T, "today counts"); assert.equal(l.dateOf(29, 12, null, T), "2027-12-29");
  assert.equal(l.dateOf(29, 2, null, T), "2028-02-29"); assert.equal(l.dateOf(1, 3, 2028, T), "2028-03-01"); assert.equal(l.dateOf(20, 12, 2026, T), "2026-12-20", "a year they wrote is kept");
  for (const bad of [[31, 2, null], [1, 13, null], ["4", 1, null], [null, null, null], [1, 1, 1999]]) assert.equal(l.dateOf(bad[0], bad[1], bad[2], T), null);
});
test("a list becomes rows to check, and nothing is saved until then", async () => {
  const u = await person(); sent = [];
  reply = "Here:\n```json\n" + JSON.stringify({ items: [item(" Start  essays ", 4, 1, { time: "15:30", remind: 0 }), item("SPARK", 26, 2, { time: "3:30 PM", remind: 7 }), item("spark", 26, 2, { time: "15:30" }), item("Someday", null, null, { time: "10:00", remind: 10 }), item("", 1, 1), null] }) + "\n```";
  assert.deepEqual(await l.readList(q, u, T, "Jan 4: essays\nFeb 26: SPARK"), [row("Start essays", "2027-01-04", "15:30", 0), row("SPARK", "2027-02-26", "15:30"), row("Someday", null)]);
  assert.match(sent[0].messages[0].content, /Today is Wednesday, 2026-12-30\. The days after it: Thu 2026-12-31, Fri 2027-01-01,/); assert.match(sent[0].messages[1].content, /essays\nFeb 26/);
  await l.readList(q, u, T, "", new Uint8Array([0xff, 0xd8, 0xff, 1])); assert.match(sent[1].messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/);
  assert.deepEqual(await c.todosOf(q, u, T), []);
});
test("empty, huge or wrong things aren't sent, an outage doesn't count, and there's a monthly limit", async () => {
  const u = await person(), reads = async () => (await q("select reads from lists_read where user_id = $1", [u]))[0]?.reads; sent = [];
  assert.match(String(await l.readList(q, u, T, "  ")), /Paste your list/); assert.match(String(await l.readList(q, u, T, "x".repeat(l.MOST_TEXT + 1))), /a lot/); assert.match(String(await l.readList(q, u, T, "", new Uint8Array([1, 2, 3]))), /picture/);
  assert.equal(sent.length, 0); assert.equal(await reads(), undefined);
  status = 503; assert.match(String(await l.readList(q, u, T, "a")), /isn't answering/); status = 200; assert.equal(await reads(), 0);
  reply = '{"items": []}'; assert.match(String(await l.readList(q, u, T, "hello")), /couldn't find/); assert.equal(await reads(), 1);
  await q("update lists_read set reads = $2 where user_id = $1", [u, l.LISTS_A_MONTH]); assert.match(String(await l.readList(q, u, T, "a")), /limit/);
  await q("update lists_read set month = '2020-01' where user_id = $1", [u]); await l.readList(q, u, T, "a"); assert.equal(await reads(), 1);
});
test("a list is added whole or not at all, never twice, and stays off the calendar if they say so", async () => {
  const a = await person(), b = await person(), all = [row("Essays", "2027-01-04", "15:30", 0), row("SPARK", "2027-02-26"), row("Someday", null)];
  assert.match(String(await c.addTodos(q, a, [...all, row("Bad", "2027-02-31")], T, false)), /“Bad”: Check the date/); assert.match(String(await c.addTodos(q, a, [row(" ", null)], T, false)), /no name/); assert.match(String(await c.addTodos(q, a, [], T, false)), /at least one/);
  assert.deepEqual(await c.todosOf(q, a, T), [], "one wrong line, so none of it");
  assert.deepEqual(await c.addTodos(q, a, [...all, row("essays", "2027-01-04", "15:30")], T, false), { added: 3, there: 1 }); assert.deepEqual(await c.addTodos(q, a, all, T, false), { added: 0, there: 3 });
  assert.deepEqual(await c.addTodos(q, b, all, T, true), { added: 3, there: 0 }, "someone else's list is their own");
  const mine = await c.todosOf(q, a, T), theirs = await c.todosOf(q, b, T);
  assert.deepEqual(mine.map((t) => [t.title, t.day, t.at, t.remind, t.hidden]).sort(), [["Essays", "2027-01-04", "15:30", 0, false], ["SPARK", "2027-02-26", null, null, false], ["Someday", null, null, null, false]]); assert.ok(theirs.every((t) => t.hidden));
  assert.deepEqual(await c.addTodos(q, b, all, T, false), { added: 0, there: 3 }); assert.deepEqual((await c.todosOf(q, b, T)).filter((t) => t.day).map((t) => t.hidden), [false, false], "added again for the calendar, so now it shows");
  const many = Array.from({ length: c.MOST_TODOS - 2 }, (_, i) => row(`t${i}`, "2027-01-05"));
  assert.match(String(await c.addTodos(q, a, many, T, false)), /more than 100/); assert.equal((await c.todosOf(q, a, T)).length, 3); assert.deepEqual(await c.addTodos(q, a, many.slice(1), T, false), { added: 97, there: 0 });
});
