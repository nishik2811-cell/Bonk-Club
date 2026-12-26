import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "../lib/days.ts";
import { localDb } from "../lib/db.ts";
import * as f from "../lib/friends.ts";
import * as g from "../lib/goals.ts";
import * as p from "../lib/profile.ts";
import * as r from "../lib/recap.ts";

const q = await localDb(), MON = "2026-09-14", NOW = new Date("2026-09-22T10:00:00Z"); // a Tuesday: the week that's over is the 14th to the 20th
let n = 0;
async function person(name: string) {
  const id = String((await q("insert into users (name, email, username, email_verified_at) values ($1, $2, $3, now()) returning id", [name, `p${++n}@example.com`, `p${n}`]))[0].id);
  await g.addGoal(q, id, "2026-09-07", { title: "Study", days: 127, targetMinutes: 60 });
  return id;
}
const pals = async (a: string, b: string) => { await f.ask(q, a, b); await f.accept(q, b, a); };
const did = async (id: string, day: string, minutes: number, subject: string | null = null) => q("insert into sessions (goal_id, user_id, day, subject, added_minutes) values ($1, $2, $3::date, $4, $5)", [(await g.myGoals(q, id, day))[0].id, id, day, subject, minutes]);
const poke = (a: string, b: string, day: string) => q("insert into pokes (from_id, to_id, day, kind, why) values ($1, $2, $3::date, 'bonk', 'unfinished goals')", [a, b, day]);

test("the recap is about the whole week that's over, and only that", async () => {
  const [a, b, c] = [await person("Asha"), await person("Ravi"), await person("Meera")]; await pals(a, b); await pals(a, c);
  await did(a, MON, 60, "Physics"); await did(a, addDays(MON, 1), 90, "Maths"); await did(a, addDays(MON, 6), 30, "Maths"); await did(a, addDays(MON, 7), 500); await did(a, addDays(MON, -1), 45); await did(b, MON, 300);
  await poke(a, b, MON); await poke(a, b, addDays(MON, 2)); await poke(c, b, addDays(MON, 3)); await poke(b, a, addDays(MON, 6)); await poke(a, c, addDays(MON, 7));
  const x = await r.recap(q, a, "UTC", NOW);
  assert.deepEqual([x.from, x.to, x.minutes, x.before], [MON, "2026-09-20", 180, 45]); assert.deepEqual(x.daily, [60, 90, 0, 0, 0, 0, 30]);
  assert.deepEqual([x.full, x.set], [2, 7], "an unfinished Sunday was a missed day too"); assert.deepEqual([x.place, x.of], [2, 3]);
  assert.deepEqual(x.bonked, [{ name: "Ravi", you: false, n: 3 }, { name: "Asha", you: true, n: 1 }]); assert.deepEqual([x.gave, x.took], [2, 1]); assert.equal(x.streak, 0, "Sunday was missed"); assert.deepEqual(x.topics.map((s) => s.name), ["Maths", "Physics"]);
  assert.equal(await r.recapReady(q, a, "2026-09-22"), true); await r.sawRecap(q, a, "2026-09-22"); assert.equal(await r.recapReady(q, a, "2026-09-22"), false); assert.equal(await r.recapReady(q, a, "2026-09-28"), true, "a new one each Monday");
  const nobody = await person("Zoya"); assert.equal(await r.recapReady(q, nobody, "2026-09-22"), false); assert.ok(r.isQuiet(await r.recap(q, nobody, "UTC", NOW)));
});
test("the streak is the one they had on Sunday, and sessions without a goal make a recap too", async () => {
  const a = await person("Asha"); for (let d = -7; d < 7; d++) await did(a, addDays(MON, d), 60); await did(a, "2026-09-22", 60); // then Monday was missed
  assert.equal((await r.recap(q, a, "UTC", NOW)).streak, 14);
  const b = await person("Ravi"); await q("insert into sessions (user_id, day, subject, round, planned_minutes, started_at, ended_at) values ($1, $2::date, 'Editing', 1, 50, $2::date + interval '9 hours', $2::date + interval '9 hours 50 minutes')", [b, MON]);
  const x = await r.recap(q, b, "UTC", NOW); assert.deepEqual([x.minutes, x.loose, r.isQuiet(x)], [0, 50, false]); assert.equal(await r.recapReady(q, b, "2026-09-22"), true);
  await p.share(q, b, { kind: "week", title: "My week", week: x }, ""); assert.equal("loose" in (await p.rings(q, b))[0].stories[0].week!, false, "that part is only theirs");
});
test("a shared recap only names people its viewer is friends with", async () => {
  const [a, b, c, d] = [await person("Asha"), await person("Ravi"), await person("Meera"), await person("Dev")]; for (const x of [b, c, d]) await pals(a, x); await pals(b, c);
  for (const x of [b, c, d]) await poke(a, x, MON);
  await did(a, MON, 60); const week = await r.recap(q, a, "UTC", NOW);
  assert.equal(await p.share(q, a, { kind: "week", title: "My week", week }, "phew"), true);
  const seen = async (who: string) => (await p.rings(q, who)).find((x) => x.id === a)!.stories[0].week!;
  assert.deepEqual((await seen(b)).hit.map((h) => h.name).sort(), ["Meera", "you"]); assert.equal((await seen(b)).others, 1);
  await q("update users set sees = 'me' where id = $1", [c]); assert.deepEqual([(await seen(b)).hit.map((h) => h.name), (await seen(b)).others], [["you"], 2]);
  assert.deepEqual((await seen(d)).hit.map((h) => h.name), ["you"]); assert.equal(JSON.stringify(await seen(d)).includes("Meera"), false); assert.equal((await seen(b)).minutes, 60);
  assert.equal("bonked" in (await seen(b)), false, "the private part isn't stored"); assert.equal("topics" in (await seen(b)), false);
});
