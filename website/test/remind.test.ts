import assert from "node:assert/strict";
import { before, test } from "node:test";
import * as c from "../lib/calendar.ts";
import { addDays, dayFor } from "../lib/days.ts";
import { localDb, type Query } from "../lib/db.ts";
import { skipLateStart } from "../lib/goals.ts";
import { newsOf } from "../lib/news.ts";
import { arm, fire, type Waiting } from "../lib/remind.ts";

let q: Query, n = 0;
const T = "2026-12-21", D = (k: number) => addDays(T, k), at = (s: string) => Date.parse(`${s}:00+05:30`), NOW = at(`${T}T09:00`); // a Monday
before(async () => { q = await localDb(); });
const person = async () => String((await q("insert into users (name, email, email_verified_at, time_zone) values ('T', $1, now(), 'Asia/Kolkata') returning id", [`r${++n}@example.com`]))[0].id);
const box = () => { const sent: Waiting[] = []; return { sent, send: async (m: Waiting) => { sent.push(m); } }; };
const one = async (u: string, day = T) => (await c.todosOf(q, u, T, day)).find((t) => t.day === day)!;

test("a reminder waits for the right minute, moves with its to-do, and goes out once", async () => {
  const u = await person(), { sent, send } = box(), said: any[] = [], by = async (_: Query, me: string, news: any, __: any, always?: boolean) => { said.push([me, news.title, news.body, always]); return 1; };
  assert.equal(await c.addTodo(q, u, "Panel interview", D(1), T, 0, { at: "14:00", remind: "30" }), undefined);
  await arm(q, u, NOW, send); await arm(q, u, NOW, send); assert.deepEqual(sent.map((m) => m.at), [at(`${D(1)}T13:30`)], "sent off once");
  const t = await one(u, D(1)), old = sent[0]; assert.deepEqual([t.at, t.remind], ["14:00", 30]);
  assert.equal(await c.saveTodo(q, u, T, t.id, "Panel 1", D(1), { at: "15:00", remind: "10" }), undefined);
  await arm(q, u, NOW, send); const now = sent[1]; assert.equal(now.at, at(`${D(1)}T14:50`));
  await fire(q, old, by as any, send, old.at); assert.deepEqual(said, [], "the old time says nothing");
  await fire(q, now, by as any, send, now.at - 5000); assert.equal(sent.length, 3, "too early, so it waits again"); assert.deepEqual(said, []);
  await Promise.all([fire(q, now, by as any, send, now.at), fire(q, now, by as any, send, now.at)]);
  assert.deepEqual(said, [[u, "Panel 1", "Today, Dec 22, 15:00", true]]); assert.equal(sent.length, 3);
  await fire(q, { todo: "1; drop", at: 1 } as any, by as any, send);
});
test("no reminder for what's done or deleted, and a repeating one goes on to its next day", async () => {
  const u = await person(), { sent, send } = box(), by = (async () => 1) as any;
  await c.addTodo(q, u, "Lab file", T, T, 0, { at: "18:00", remind: "0" }); await arm(q, u, NOW, send); const t = await one(u);
  await c.tickTodo(q, u, T, t.id, true); await arm(q, u, NOW, send); assert.equal((await q("select remind_at from todos where id = $1", [t.id]))[0].remind_at, null);
  await c.removeTodo(q, u, t.id); sent.length = 0;
  await c.addTodo(q, u, "Laundry", T, T, 0b10010, { at: "01:00", remind: "60" }); await arm(q, u, NOW, send); // 1am on a Tuesday is still that Tuesday's night
  assert.equal(sent[0].at, at(`${D(2)}T00:00`)); await fire(q, sent[0], by, send, sent[0].at); assert.equal(sent[1].at, at(`${D(5)}T00:00`));
  await c.tickTodo(q, u, D(4), sent[0].todo, true, D(4)); await arm(q, u, sent[0].at, send); assert.equal(sent[2].at, at(`${D(9)}T00:00`), "Friday's is done already");
});
test("if it can't be set, the next change tries again", async () => {
  const u = await person(), { sent, send } = box(); await c.addTodo(q, u, "Call", T, T, 0, { at: "18:00", remind: "0" });
  await assert.rejects(arm(q, u, NOW, async () => { throw new Error("no queue"); })); await arm(q, u, NOW, send); assert.equal(sent.length, 1);
});
test("the live site sends them the way every Vercel project is allowed to", async () => {
  const u = await person(), was = { ...process.env }, real = globalThis.fetch, asked: Request[] = []; await c.addTodo(q, u, "Call", addDays(dayFor("Asia/Kolkata"), 1), dayFor("Asia/Kolkata"), 0, { at: "18:00", remind: "0" });
  Object.assign(process.env, { VERCEL: "1", NODE_ENV: "production", VERCEL_DEPLOYMENT_ID: "dpl_test", VERCEL_REGION: "sin1", VERCEL_OIDC_TOKEN: `e30.${Buffer.from(JSON.stringify({ exp: 4e9 })).toString("base64url")}.x` });
  globalThis.fetch = async (url, init) => { asked.push(new Request(url as string, { method: "POST", headers: init?.headers })); return new Response("{}", { status: 201, headers: { "Vqs-Message-Id": "1" } }); };
  try { await arm(q, u); } finally { globalThis.fetch = real; for (const k of ["VERCEL", "NODE_ENV", "VERCEL_DEPLOYMENT_ID", "VERCEL_REGION", "VERCEL_OIDC_TOKEN"]) if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; }
  assert.equal(asked.length, 1); assert.match(asked[0].url, /sin1.*reminders/); assert.equal(asked[0].headers.get("vqs-routing"), null, "\"follow\" is turned away");
});
test("one that went out is in the bell", async () => {
  const u = await person(), { sent, send } = box(), today = dayFor("Asia/Kolkata"); await c.addTodo(q, u, "Call", addDays(today, 1), today, 0, { at: "18:00", remind: "0" }); await arm(q, u, Date.now(), send);
  await q("update todos set remind_at = now() - interval '1 minute' where user_id = $1", [u]); const [{ ms }] = await q("select (extract(epoch from remind_at) * 1000)::float8 as ms from todos where user_id = $1", [u]);
  await fire(q, { todo: sent[0].todo, at: ms }, (async () => 1) as any, send); await q("update users set news_seen = now() - interval '1 hour' where id = $1", [u]); const [got] = await newsOf(q, u, { time_zone: "Asia/Kolkata", day_ends: 4 }); assert.deepEqual([got.title, got.url, got.fresh], ["Reminder: Call", "/todo", true]);
});

test("a to-do on several days has a tick for each, and can be renamed and moved", async () => {
  const u = await person(), other = await person();
  assert.equal(await c.addTodo(q, u, "Interviews", D(1), T, 0, { until: D(3) }), undefined);
  const on = async () => (await c.repeatsOf(q, u, D(-9), D(20))).map((t) => [t.day, t.done]), t = await one(u, D(1)); assert.deepEqual(await on(), [[D(1), false], [D(2), false], [D(3), false]]);
  await c.tickTodo(q, u, D(2), t.id, true, D(2)); assert.deepEqual((await on()).map((x) => x[1]), [false, true, false]);
  assert.match((await c.saveTodo(q, other, T, t.id, "x", D(1), {}))!, /list/); assert.match((await c.saveTodo(q, u, T, t.id, " ", D(1), {}))!, /Type/); assert.match((await c.saveTodo(q, u, T, t.id, "x", D(3), { until: D(1) }))!, /before/);
  for (const bad of [{ remind: "10" }, { at: "25:00" }, { at: "10:00", remind: "7" }]) assert.equal(typeof (await c.saveTodo(q, u, T, t.id, "x", D(1), bad)), "string");
  await c.removeTodo(q, u, t.id, D(3)); await c.saveTodo(q, u, T, t.id, "Dice interviews", D(1), { until: D(3) }); assert.equal((await on()).length, 2, "a new name doesn't bring back a day they deleted");
  await c.saveTodo(q, u, T, t.id, "Dice interviews", D(2), {}); assert.deepEqual((await c.todosOf(q, u, D(2), D(2))).map((x) => [x.title, x.day, x.done, x.days]), [["Dice interviews", D(2), true, 0]], "one day again, still ticked");
  await c.saveTodo(q, u, T, t.id, "Dice interviews", D(2), { until: D(3) }); assert.deepEqual(await on(), [[D(2), true], [D(3), false]]);
});
test("days that are over show what was on them, done or not", async () => {
  const u = await person(); await c.addTodo(q, u, "Resume", D(1), T); await c.addTodo(q, u, "Laundry", T, T, 127); await c.addTodo(q, u, "Someday", "", T);
  const [r, s] = ["Resume", "Someday"].map((x) => x); const all = await c.todosOf(q, u, T); await c.tickTodo(q, u, D(3), all.find((t) => t.title === s)!.id, true);
  assert.deepEqual((await c.pastTodos(q, u, D(1), D(3))).filter((t) => t.title !== "Laundry").map((t) => [t.title, t.on, t.done]).sort(), [[r, D(1), false], [s, D(3), true]]);
  assert.equal(await c.firstDay(q, u), T); assert.equal(await c.firstDay(q, await person()), null);
});
test("what's started after midnight begins on the new day, unless something was done that night", async () => {
  const u = await person(), start = async (title: string, made: string) => String((await q("insert into goals (user_id, title, days, starts_on, made_at) values ($1, $2, 127, '2026-01-10', $3) returning id", [u, title, made]))[0].id), first = async () => (await q("select title, starts_on::text as day from goals where user_id = $1 order by id", [u])).map((g) => g.day);
  await start("late", "2026-01-11T01:00+05:30"); const done = await start("done", "2026-01-11T01:00+05:30"); await start("evening", "2026-01-10T22:00+05:30"); await q("insert into checkins (goal_id, day) values ($1, '2026-01-10')", [done]);
  await skipLateStart(q, u); await skipLateStart(q, u); assert.deepEqual(await first(), ["2026-01-11", "2026-01-10", "2026-01-10"]);
});
