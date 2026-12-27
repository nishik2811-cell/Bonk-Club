import assert from "node:assert/strict";
import { before, test } from "node:test";
import { localDb, type Query } from "../lib/db.ts";
import { addDays } from "../lib/days.ts";
import * as g from "../lib/goals.ts";
import * as p from "../lib/plan.ts";

let q: Query, n = 0;
before(async () => { q = await localDb(); });
const D = (k: number) => addDays("2026-12-21", k); // a Monday
const person = async () => String((await q("insert into users (name, email, email_verified_at) values ('T', $1, now()) returning id", [`p${++n}@example.com`]))[0].id);
async function start(minutes = 120, topics = 14) {
  const u = await person();
  await q(`insert into plans (user_id, goal, weeks, days, minutes, base_minutes, state) values ($1, 'Physics', 2, 127, $2, $3, 'draft')`, [u, minutes, p.baseFor(minutes)]);
  await q("insert into plan_days (plan_id, n, topic, task) select p.id, i, 'Topic ' || i, 'Do it' from plans p, generate_series(1, $2::int) i where p.user_id = $1", [u, topics]);
  assert.equal(await p.usePlan(q, u, D(0), "friends"), true);
  return u;
}
const target = async (u: string, k: number) => { await p.settle(q, u, D(k)); return (await g.dayItems(q, u, D(k)))[0]?.target_minutes; };
const study = async (u: string, k: number, minutes: number, today = k) => assert.equal(await g.addMinutes(q, u, D(today), D(k), (await g.dayItems(q, u, D(k)))[0].id, minutes), true);
const plan = async (u: string, k: number) => (await p.activePlan(q, u, D(k)))!;

test("keeping up changes nothing, and there's room under the limit", async () => {
  const u = await start();
  for (let k = 0; k < 5; k++) { assert.equal(await target(u, k), 95); await study(u, k, 95); }
  assert.equal((await q("select 1 from goals where user_id = $1", [u])).length, 1, "no needless new versions");
  assert.equal(p.paceText(await plan(u, 5), D(5)), "");
});
test("a missed day is shared over the days left, and past days keep their time", async () => {
  const u = await start();
  await target(u, 0); await study(u, 0, 95);
  assert.equal(await target(u, 2), 105, "day 1 was missed: 13 topics over 12 days");
  assert.equal((await g.dayItems(q, u, D(1)))[0].target_minutes, 95);
  assert.equal(p.paceText(await plan(u, 2), D(2)), "You're 1h\u00a035\u00a0min behind, so each day is now 1h\u00a045\u00a0min instead of 1h\u00a035\u00a0min.");
  await study(u, 1, 95, 2); // filled in late, which is allowed until the day ends
  assert.equal(await target(u, 2), 95);
});
test("nothing done today changes today, but half and extra days change the next one", async () => {
  const u = await start();
  await target(u, 0); await study(u, 0, 40); assert.equal(await target(u, 0), 95);
  assert.equal(await target(u, 1), 100);
  await study(u, 1, 300); assert.equal(await target(u, 1), 100);
  const t = await target(u, 2); assert.ok(t! < 95, `ahead now: ${t}`);
  assert.match(p.paceText(await plan(u, 2), D(2)), /ahead, so each day is now only/);
});
test("a late fill-in after studying today keeps today's minutes", async () => {
  const u = await start();
  await target(u, 0); await target(u, 1); await study(u, 1, 30); await study(u, 0, 95, 1);
  assert.equal(await target(u, 1), 95);
  assert.equal((await g.dayItems(q, u, D(1)))[0].minutes, 30);
});
test("it never goes over the limit by itself; then it's their choice", async () => {
  const u = await start();
  assert.equal(await target(u, 6), 120);
  let now = await plan(u, 6);
  assert.deepEqual([p.pace(now, D(6)).fits, p.pace(now, D(6)).target], [false, 120]);
  const w = p.ways(now, D(6));
  assert.deepEqual([w.minutes, w.ends_on, w.kept, w.topics], [170, D(17), 0, 10]); // 1,330 minutes at 2h is 11.1 days; 12 counting today
  assert.equal(await p.giveRoom(q, u, D(6), "date"), true);
  assert.equal(await target(u, 6), 120, "more room can't make today shorter");
  assert.ok((await target(u, 7))! <= 120);
  assert.equal(p.pace(await plan(u, 6), D(6)).fits, true);
  assert.equal(await p.giveRoom(q, u, D(6), "time"), false, "it fits again, so there's nothing to choose");
  const v = await start(); await target(v, 6); await p.giveRoom(q, v, D(6), "time"); assert.equal(await target(v, 6), 170);
  // Left alone at the limit, a plan that fits really does end on time.
  const w2 = await start(); await target(w2, 2);
  for (let k = 2; k < 14; k++) { const t = await target(w2, k); if (t) await study(w2, k, t); }
  assert.equal(await target(w2, 14), undefined); assert.equal(await plan(w2, 14), undefined, "finished");
});
test("running out of days waits, and starting again doesn't count the gap as missed", async () => {
  const u = await start();
  await target(u, 0); assert.equal(await target(u, 16), undefined);
  assert.equal(p.ways(await plan(u, 16), D(16)).minutes, null);
  await p.giveRoom(q, u, D(16), "date");
  assert.ok((await g.dayItems(q, u, D(16)))[0].target_minutes! <= 120);
  assert.deepEqual(await g.dayItems(q, u, D(15)), []);
});
test("every topic lands on a day, in order", async () => {
  const u = await start();
  await target(u, 0); await study(u, 0, 95); await target(u, 2);
  const at = p.place(await plan(u, 2), D(2));
  assert.deepEqual(at.slice(0, 3).map((x) => x.state), ["done", "today", "today"]);
  assert.ok(at.every((x) => x.state !== "nofit") && at.slice(2).every((x, i, a) => !i || !x.day || x.day >= (a[i - 1].day ?? "")), JSON.stringify(at));
  assert.equal(p.nowOn(await plan(u, 2)), 1);
});
test("finishing early ends it, and stopping keeps today", async () => {
  const u = await start(120, 2);
  await target(u, 0); await study(u, 0, 190);
  assert.equal(await target(u, 1), undefined); assert.equal(await plan(u, 1), undefined);
  assert.equal((await g.dayItems(q, u, D(0)))[0].minutes, 190);
  const v = await start(); await target(v, 0); await p.stopPlan(q, u, D(0), (await plan(v, 0)).id); assert.ok(await plan(v, 0), "only your own"); await p.stopPlan(q, v, D(0), (await plan(v, 0)).id);
  assert.deepEqual([(await g.dayItems(q, v, D(0))).length, (await g.dayItems(q, v, D(1))).length], [1, 0]);
});
test("the goals page can rename a plan's goal but not change its time or remove it", async () => {
  const u = await start(); await target(u, 1);
  const [goal] = await g.myGoals(q, u, D(1));
  assert.equal(goal.planned, true);
  await g.changeGoal(q, u, D(1), goal.id, { title: "Physics finals", days: 1, targetMinutes: 5, sees: "me" });
  assert.equal(await g.removeGoal(q, u, D(1), goal.id), false);
  const [after] = await g.myGoals(q, u, D(1));
  assert.deepEqual([after.title, after.days, after.target_minutes, after.sees, after.next], ["Physics finals", 127, goal.target_minutes, "me", null]);
});
test("up to five plans at a time, and typed plans are checked", async () => {
  const u = await start();
  await q("insert into plans (user_id, goal, weeks, days, minutes, state) values ($1, 'More', 1, 127, 60, 'draft')", [u]);
  const more = () => q("insert into plans (user_id, goal, weeks, days, minutes, state) values ($1, 'More', 1, 127, 60, 'draft')", [u]);
  for (let i = 1; i < p.MOST_PLANS; i++) { assert.equal(await p.usePlan(q, u, D(0), "me"), true); await more(); }
  assert.equal(await p.usePlan(q, u, D(0), "me"), false); assert.equal((await p.activePlans(q, u, D(0))).length, p.MOST_PLANS);
  const ok = { goal: " Learn\nRust ", level: "", span: 28, days: [0, 2], minutes: 60 };
  assert.deepEqual(p.cleanPlan(ok, "2026-12-21"), { goal: "Learn Rust", level: "", span: 28, days: 5, minutes: 60 });
  for (const bad of [{ goal: "" }, { span: 367 }, { span: 1.5 }, { span: 0 }, { span: 2, days: [5] }, { days: [] }, { minutes: 5 }, { minutes: NaN }]) assert.equal(typeof p.cleanPlan({ ...ok, ...bad }, "2026-12-21"), "string");
});
test("two plans keep their own time, and removing one leaves the other alone", async () => {
  const u = await start(), [first] = await p.activePlans(q, u, D(0));
  await q("with p as (insert into plans (user_id, goal, weeks, days, minutes, base_minutes, state) values ($1, 'Guitar', 2, 127, 60, 45, 'draft') returning id) insert into plan_days (plan_id, n, topic, task) select id, n, 'Song ' || n, 'Play it' from p, generate_series(1, 14) n", [u]);
  assert.equal(await p.usePlan(q, u, D(0), "me"), true); await p.settle(q, u, D(0));
  const second = (await p.activePlans(q, u, D(0))).find((x) => x.id !== first.id)!; assert.equal((await p.activePlan(q, u, D(0), second.id))!.goal, "Guitar"); assert.equal(await p.activePlan(q, u, D(0), "999999"), undefined);
  await q("insert into sessions (goal_id, day, added_minutes) values ($1, $2::date, 45)", [second.goal_id, D(0)]); await p.settle(q, u, D(2));
  const [a, b] = [await p.activePlan(q, u, D(2), first.id), await p.activePlan(q, u, D(2), second.id)]; assert.deepEqual([a!.now, b!.now], [0, 45]);
  assert.equal((await g.dayItems(q, u, D(2))).length, 2);
  await p.stopPlan(q, u, D(2), first.id); assert.deepEqual((await p.activePlans(q, u, D(3))).map((x) => x.id), [second.id]); assert.deepEqual((await g.dayItems(q, u, D(3))).map((i) => i.title), ["Guitar"]);
});
const CLASSES = (from: number, to: number, days = [1]) => JSON.stringify(days.map((day) => ({ day, from, to, name: "X", kind: "lecture", teacher: "", room: "" })));
const table = (u: string, classes: string) => q("insert into timetables (user_id, classes) values ($1, $2::text::jsonb) on conflict (user_id) do update set classes = excluded.classes", [u, classes]);
test("a free day gets more and a full one less, it all still adds up, and never goes over their limit", async () => {
  const u = await start(); await table(u, CLASSES(540, 900)); // Tuesdays: six hours of classes
  assert.equal(await target(u, 0), 105); let now = await plan(u, 0), x = p.pace(now, D(0));
  assert.deepEqual(x.loads.slice(0, 7), [105, x.loads[1], 105, 105, 105, 105, 105]); assert.ok(x.loads[1] < 50 && x.fits && x.uneven);
  assert.ok(x.loads.reduce((n, m) => n + m, 0) >= x.left - 5); assert.equal(p.paceText(now, D(0)), "", "that's neither ahead nor behind");
  for (let k = 0; k < 4; k++) { const t = (await target(u, k))!; await study(u, k, t); } await target(u, 4); assert.equal(p.paceText(await plan(u, 4), D(4)), "", "nor after a light day");
  const v = await start(); await table(v, CLASSES(480, 1080, [0, 1, 2, 3, 4])); await target(v, 0); x = p.pace(await plan(v, 0), D(0)); assert.deepEqual([x.loads[5], Math.max(...x.loads)], [120, 120], "two hours is the most they said"); assert.ok(x.loads[0] < 95 && x.loads.reduce((n, m) => n + m, 0) >= x.left - 5);
  await q("update plans set stretch = true where user_id = $1", [v]); x = p.pace(await plan(v, 0), D(0)); assert.ok(x.loads[5] > 180 && x.loads[0] < 60, "the planner chose the time, so a free day can take more");
  now = await plan(v, 4); await target(v, 6); assert.match(p.paceText(await plan(v, 6), D(6)), /behind, so the days left are a little longer|^$/);
});
test("what they add today counts from tomorrow: to-dos, exams, other goals and plans all take room", async () => {
  const u = await start(); assert.equal(await target(u, 0), 95);
  await q("insert into todos (user_id, title, day) select $1, 'Job ' || i, $2::date from generate_series(1, 6) i", [u, D(0)]); await q("insert into todos (user_id, title, day, days) values ($1, 'Laundry', $2::date, 4)", [u, D(0)]);
  await q("insert into goals (user_id, title, days, target_minutes, starts_on) values ($1, 'Gym', 2, 90, $2::date)", [u, D(0)]); await q("insert into exams (user_id, subject, day) values ($1, 'Maths', $2::date)", [u, D(3)]);
  assert.equal(await target(u, 0), 95, "today can't be made easier");
  const line = (await plan(u, 0)).goal_id, r = await p.roomOf(q, u, D(0), D(0), line); assert.deepEqual([r.week, r.dates[D(0)], r.dates[D(3)]], [[0, 90, 30, 0, 0, 0, 0], 180, 180]);
  assert.ok((await p.roomOf(q, u, D(0))).dates[D(1)] === 95, "for another plan, this one takes its usual time"); assert.equal((await p.roomOf(q, u, D(0))).dates[D(14)], undefined, "until it ends");
  await target(u, 1); const { loads } = p.pace(await plan(u, 1), D(1)); assert.ok(loads[0] < loads[3] && loads[2] < loads[0], "Gym on Tuesday, the exam on Thursday");
});
test("classes at the same time count once, breaks don't, and a short plan is the same every day", async () => {
  const u = await start(50, 14); await table(u, JSON.stringify([...JSON.parse(CLASSES(540, 660)), ...JSON.parse(CLASSES(600, 720)), { day: 1, from: 720, to: 780, name: "Lunch", kind: "break" }]));
  assert.deepEqual((await p.roomOf(q, u, D(0))).classes, [0, 180, 0, 0, 0, 0, 0]); await target(u, 0); assert.equal(p.pace(await plan(u, 0), D(0)).uneven, false);
});
