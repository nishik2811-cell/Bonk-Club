import assert from "node:assert/strict";
import { before, test } from "node:test";
import { localDb, type Query } from "../lib/db.ts";
import { freshNews, newsOf, readAll, readOne } from "../lib/news.ts";

let q: Query, n = 0;
before(async () => { q = await localDb(); });
const zone = { time_zone: "Asia/Kolkata", day_ends: 4 };
const person = async (name = "T") => String((await q("insert into users (name, email, email_verified_at, news_seen) values ($1, $2, now(), now() - interval '1 day') returning id", [name, `n${++n}@example.com`]))[0].id);

test("everything that happened is in one list, newest first, and only yours", async () => {
  const me = await person(), ravi = await person("Ravi"), zoya = await person("Zoya");
  await q("insert into friendships (from_id, to_id) values ($1, $2)", [zoya, me]); await q("insert into friendships (from_id, to_id, accepted_at) values ($1, $2, now() - interval '2 days')", [me, ravi]);
  await q("insert into pokes (from_id, to_id, day, kind, why, created_at) values ($1, $2, current_date, 'bonk', 'a missed goal', now() - interval '1 hour')", [ravi, me]);
  await q("insert into classroom (user_id, token) values ($1, 'x')", [me]);
  await q(`insert into homework (user_id, course_id, id, course, title, due_at, posted_at, hidden) values ($1, '1', 'a', 'DBW', 'Lab 1', now() - interval '3 hours', now() - interval '9 days', false), ($1, '1', 'b', 'DBW', 'Lab 2', now() + interval '5 hours', now() - interval '3 days', false),
    ($1, '1', 'c', 'DBW', 'Lab 3', null, now() - interval '2 hours', false), ($1, '1', 'd', 'DBW', 'Old', null, now() - interval '40 days', false), ($1, '1', 'e', 'DBW', 'Hidden', null, now(), true)`, [me]);
  const all = await newsOf(q, me, zone); assert.deepEqual(all.map((x) => [x.title, x.fresh]), [["Zoya wants to be friends", true], ["Ravi bonked you", true], ["New assignment: Lab 3", true], ["Missed: Lab 1", true], ["Due soon: Lab 2", true], ["Ravi is your friend now", false]]);
  assert.equal(await freshNews(q, me, zone), 5); assert.equal(await freshNews(q, ravi, zone), 0); assert.deepEqual(await newsOf(q, ravi, zone), []);
  await readOne(q, me, all[1].key); await readOne(q, me, all[1].key); assert.equal(await freshNews(q, me, zone), 4); assert.equal((await newsOf(q, me, zone))[1].fresh, false);
  await readAll(q, me, Date.now() + 9e6); assert.equal(await freshNews(q, me, zone), 0); assert.equal((await newsOf(q, me, zone)).filter((x) => x.answer).length, 1); // the request is read, and still there to answer
  assert.equal((await q<{ ok: boolean }>("select news_seen <= now() as ok from users where id = $1", [me]))[0].ok, true); await readAll(q, me, 0); assert.equal(await freshNews(q, me, zone), 0); // never into the future, never back
});
test("someone banned, a group nobody is in and an exam far off aren't there", async () => {
  const me = await person(), bad = await person("Bad"); await q("update users set banned_at = now() where id = $1", [bad]); await q("insert into friendships (from_id, to_id) values ($1, $2)", [bad, me]);
  await q("with g as (insert into study_groups (name) values ('Empty') returning id) insert into group_members (group_id, user_id) select id, $1 from g", [me]);
  await q("insert into exams (user_id, subject, day) values ($1, 'Far', current_date + 20), ($1, 'Near', current_date + 2)", [me]); assert.deepEqual((await newsOf(q, me, zone)).map((x) => x.title), ["Near exam"]);
});
