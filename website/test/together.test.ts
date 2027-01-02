import assert from "node:assert/strict";
import { test } from "node:test";
import { localDb } from "../lib/db.ts";
import * as f from "../lib/friends.ts";
import * as g from "../lib/goals.ts";
import * as t from "../lib/timer.ts";
import * as w from "../lib/together.ts";

const q = await localDb(), DAY = "2026-09-21";
let n = 0;
async function person(name: string) {
  const id = String((await q("insert into users (name, email, username, email_verified_at) values ($1, $2, $3, now()) returning id", [name, `p${++n}@example.com`, `p${n}`]))[0].id);
  await g.addGoal(q, id, DAY, { title: `${name}'s goal`, days: 127, targetMinutes: 60 });
  return id;
}
const pals = async (a: string, b: string) => { await f.ask(q, a, b); await f.accept(q, b, a); };
const goalOf = async (id: string) => (await g.myGoals(q, id, DAY))[0].id;
const start = async (id: string) => t.startRound(q, id, DAY, await goalOf(id), "Work");
const pass = (id: string, minutes: number) => q("update sessions set started_at = started_at - make_interval(secs => $2::float8 * 60), paused_at = paused_at - make_interval(secs => $2::float8 * 60), ended_at = ended_at - make_interval(secs => $2::float8 * 60) where user_id = $1", [id, minutes]);
const state = async (id: string) => (await t.timerNow(q, id)).timer;
const seconds = async (id: string) => Number((await q("select coalesce(sum(seconds), 0) as s from timed x join goals g on g.id = x.goal_id where g.user_id = $1", [id]))[0].s);
const near = (a: number, b: number, by = 1500) => assert.ok(Math.abs(a - b) <= by, `${a} and ${b} are ${Math.abs(a - b)} apart`);

test("joining late ends when they do, for your own goal, and only counts your own minutes", async () => {
  const [a, b, stranger] = [await person("Asha"), await person("Ravi"), await person("Dev")]; await pals(a, b);
  assert.equal(await w.join(q, b, DAY, a), false, "they have no timer yet");
  await start(a); await pass(a, 10.4);
  assert.equal(await w.join(q, stranger, DAY, a), false, "not friends"); assert.equal(await state(stranger), null);
  assert.equal(await w.join(q, b, DAY, a), true);
  const [x, y] = [(await state(a))!, (await state(b))!];
  near(x.endsAt, y.endsAt); assert.equal(y.goal_id, await goalOf(b)); assert.equal(x.room, y.room); assert.equal(y.round, x.round);
  const [r] = await t.todaysRounds(q, b, DAY); assert.equal(r.subject, "Session 1"); assert.ok(r.minutes < 1, "none of the ten minutes before");
  assert.deepEqual((await w.together(q, a, x)).people.map((p) => [p.name, p.state]), [["Ravi", "studying"]]);
  for (const p of [a, b]) await pass(p, 14.7);
  assert.deepEqual([(await state(a))!.state, (await state(b))!.state], ["break", "break"], "over at the same moment"); near(await seconds(b), 15 * 60, 61);
  // The next round: whoever is first starts it, and nobody is counted before they press.
  await t.nextRound(q, a, DAY); assert.equal((await state(b))!.state, "break");
  await pass(a, 3); const see = await w.together(q, b, await state(b)); assert.deepEqual([see.ahead?.name, see.ahead?.round, see.ahead?.left], ["Asha", 2, 22]);
  await t.nextRound(q, b, DAY); near((await state(a))!.endsAt, (await state(b))!.endsAt); assert.equal((await state(b))!.round, 2);
});
test("a new session after a round together stays together", async () => {
  const [a, b] = [await person("Asha"), await person("Ravi")]; await pals(a, b); await start(a); await w.join(q, b, DAY, a); await pass(a, 26); await pass(b, 26);
  await t.newSession(q, a, DAY); const s = (await state(a))!; assert.deepEqual([s.subject, s.round], ["Session 1", 1]);
  assert.equal((await w.together(q, b, await state(b))).ahead?.name, "Asha"); await t.nextRound(q, b, DAY); near(s.endsAt, (await state(b))!.endsAt); assert.equal((await state(b))!.round, 1);
});
test("pausing stops only your own, and carrying on catches up with the others", async () => {
  const [a, b] = [await person("Asha"), await person("Ravi")]; await pals(a, b); await start(a); await w.join(q, b, DAY, a);
  await pass(a, 5); await pass(b, 5); await t.pauseRound(q, b); assert.equal((await state(a))!.state, "studying");
  await q("update sessions set paused_at = paused_at - interval '7 minutes', started_at = started_at - interval '7 minutes' where user_id = $1 and open", [b]); await pass(a, 7); // Ravi was away for seven of them
  await t.resumeRound(q, b); near((await state(a))!.endsAt, (await state(b))!.endsAt); near(await seconds(b), 5 * 60, 61);
  await pass(a, 13.2); await pass(b, 13.2); near(await seconds(b), 18 * 60, 100); assert.equal((await state(b))!.state, "break");
  // Everybody paused: whoever carries on first sets the end.
  const [c, d] = [await person("Meera"), await person("Dev")]; await pals(c, d); await start(c); await w.join(q, d, DAY, c); await pass(c, 5); await pass(d, 5);
  await t.pauseRound(q, c); await t.pauseRound(q, d); await t.resumeRound(q, d); const end = (await state(d))!.endsAt; await t.resumeRound(q, c); near((await state(c))!.endsAt, end);
  await t.endRound(q, c); assert.deepEqual((await w.together(q, d, await state(d))).people, [], "leaving ends it for one"); assert.equal((await state(d))!.state, "studying");
});
test("joining from a break starts the next round, and your own running round is kept", async () => {
  const [a, b] = [await person("Asha"), await person("Ravi")]; await pals(a, b); await start(a); await pass(a, 26); assert.equal((await state(a))!.state, "break");
  await start(b); await pass(b, 8); assert.equal(await w.join(q, b, DAY, a), true); near(await seconds(b), 8 * 60, 5);
  assert.equal((await state(b))!.state, "studying"); assert.equal((await w.together(q, a, await state(a))).ahead?.name, "Ravi");
  await t.nextRound(q, a, DAY); near((await state(a))!.endsAt, (await state(b))!.endsAt);
});
test("two people joining at once land in the same room", async () => {
  const [a, b, c] = [await person("Asha"), await person("Ravi"), await person("Meera")]; await pals(a, b); await pals(a, c); await start(a);
  assert.deepEqual(await Promise.all([w.join(q, b, DAY, a), w.join(q, c, DAY, a)]), [true, true]);
  assert.deepEqual((await w.together(q, a, await state(a))).people.map((p) => p.name), ["Meera", "Ravi"]);
});
test("asking reaches friends only, once, and not in the middle of a round", async () => {
  const [a, b, c, bot, stranger] = [await person("Asha"), await person("Ravi"), await person("Meera"), await person("Bot"), await person("Dev")];
  for (const x of [b, c, bot]) await pals(a, x); await q("update users set bot_at = now() where id = $1", [bot]);
  assert.deepEqual(await w.call(q, a, [b]), [], "no timer, nothing to join"); await start(a);
  assert.deepEqual((await w.call(q, a, [b, c, bot, stranger])).sort(), [b, c].sort()); assert.deepEqual(await w.call(q, a, [b]), [], "asked already");
  assert.deepEqual((await w.calling(q, b, null)).map((x) => x.name), ["Asha"]);
  await w.notNow(q, c, a); assert.deepEqual(await w.calling(q, c, null), []); assert.equal((await w.company(q, a)).find((x) => x.id === c)!.asked, true, "nobody is told");
  assert.deepEqual(await w.call(q, a, [c]), []);
  await start(b); assert.deepEqual(await w.calling(q, b, await state(b)), []); await t.endRound(q, b);
  await w.join(q, b, DAY, a); assert.equal((await q("select 1 from calls where to_id = $1", [b])).length, 0); await t.endRound(q, b);
  await w.call(q, a, [b]); await t.endRound(q, a); assert.deepEqual(await w.calling(q, b, null), [], "over with the timer"); await w.hangUp(q, a); await start(a); assert.deepEqual(await w.calling(q, b, null), []);
  // Ending and starting over is no way to buzz someone again.
  assert.deepEqual(await w.call(q, a, [b, c]), [], "told moments ago, or said no"); assert.deepEqual((await w.calling(q, b, null)).map((x) => x.name), ["Asha"], "but it is back"); assert.deepEqual(await w.calling(q, c, null), []);
  await w.hangUp(q, a); await q("update calls set at = at - interval '11 minutes'"); assert.deepEqual(await w.call(q, a, [b, c]), [b]);
  await q("update calls set at = at - interval '4 hours'"); assert.deepEqual((await w.call(q, a, [b, c])).sort(), [b, c].sort());
});
test("someone who keeps to themself can't be joined, unless they asked", async () => {
  const [a, b] = [await person("Asha"), await person("Ravi")]; await pals(a, b); await q("update users set sees = 'me' where id = $1", [a]); await start(a);
  assert.equal(await w.join(q, b, DAY, a), false); assert.equal((await w.company(q, b))[0].now, null); assert.equal((await f.friendsNow(q, b, "UTC"))[0].join, false);
  await w.call(q, a, [b]); assert.ok((await w.company(q, b))[0].now); assert.equal(await w.join(q, b, DAY, a), true);
  const [c, d] = [await person("Meera"), await person("Dev")]; await pals(c, d); await start(c); assert.equal((await f.friendsNow(q, d, "UTC"))[0].join, true);
});
test("people in the same room who aren't friends are only counted", async () => {
  const [a, b, c] = [await person("Asha"), await person("Ravi"), await person("Meera")]; await pals(a, b); await pals(a, c); await start(a); await w.join(q, b, DAY, a); await w.join(q, c, DAY, a);
  const see = await w.together(q, b, await state(b)); assert.deepEqual([see.people.map((p) => p.name), see.others], [["Asha"], 1]); assert.equal(JSON.stringify(see).includes("Meera"), false);
  for (const p of [a, b, c]) await pass(p, 26); await t.nextRound(q, c, DAY);
  assert.deepEqual([(await w.together(q, b, await state(b))).ahead?.name, (await w.together(q, a, await state(a))).ahead?.name], [null, "Meera"]);
});
test("being together wears off, and nobody is cut short by an old one", async () => {
  const [a, b] = [await person("Asha"), await person("Ravi")]; await pals(a, b); await start(a); await w.join(q, b, DAY, a);
  for (const p of [a, b]) await pass(p, 25 + 5 + 31); assert.equal((await state(b))!.state, "ready"); assert.equal((await state(b))!.room, null);
  await t.nextRound(q, a, DAY); await pass(a, 10); assert.equal((await w.together(q, b, await state(b))).ahead, null);
  await t.nextRound(q, b, DAY); assert.equal(Math.round((await state(b))!.length / 60e3), 25, "a whole round of their own"); assert.deepEqual((await w.together(q, a, await state(a))).people, []);
  assert.equal(await w.join(q, b, DAY, a), true, "but they can join again"); near((await state(a))!.endsAt, (await state(b))!.endsAt);
  await t.pauseRound(q, b); await pass(b, 31); await t.resumeRound(q, b); assert.equal((await state(b))!.room, null, "a long pause is the same");
});
test("carrying on after the others went on to the next round finishes your own first", async () => {
  const [a, b] = [await person("Asha"), await person("Ravi")]; await pals(a, b); await start(a); await w.join(q, b, DAY, a); await pass(a, 5); await pass(b, 5);
  await t.pauseRound(q, b); await pass(b, 21); await pass(a, 21); await t.nextRound(q, a, DAY); await t.resumeRound(q, b);
  const s = (await state(b))!; assert.equal(s.round, 1); near(s.endsAt - (await t.timerNow(q, b)).now, 20 * 60e3, 3000);
});
test("joining works after your last goal is gone", async () => {
  const [a, b] = [await person("Asha"), await person("Ravi")]; await pals(a, b); await start(b); await pass(b, 3); await start(a); await q("update goals set ends_on = $2::date - 1 where user_id = $1", [b, DAY]);
  assert.equal(await w.join(q, b, DAY, a), true); assert.equal((await state(b))!.goal_id, null);
});
