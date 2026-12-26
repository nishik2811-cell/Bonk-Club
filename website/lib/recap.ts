// The week that's over, Monday to Sunday, in a few slides: how long, which days, the streak, and who got bonked.
import type { Query } from "./db.ts";
import { addDays, dayFor, weekday, type Local } from "./days.ts";
import { friendIds } from "./friends.ts";
import { DAYS } from "./progress.ts";
import { may } from "./sees.ts";
import { stats, subjects } from "./stats.ts";

// What a shared one shows. "hit" is who they hit: only friends of whoever is looking are named, the rest are counted.
export type Week = { from: string; to: string; minutes: number; daily: number[]; full: number; set: number; streak: number; gave: number; took: number; hit: { id: string; n: number }[] };
export type Recap = Week & {
  before: number; // minutes, the week before
  place: number; of: number; // on the leaderboard
  bonked: { name: string; you: boolean; n: number }[]; // most first, among you and your friends
  topics: { name: string; minutes: number }[];
  loose: number; // minutes in sessions with no goal, which count nowhere else and only they see
};
export const mondayBefore = (today: string) => addDays(today, -weekday(today) - 7);
const noon = (day: string) => new Date(day + "T12:00:00Z"); // the same day nearly everywhere; the days themselves are worked out per person

export async function recap(q: Query, me: string, zone: Local, now = new Date()): Promise<Recap> {
  const from = mondayBefore(dayFor(zone, now)), to = addDays(from, 6), ids = [me, ...(await friendIds(q, me))];
  const [all, last, [{ streak }], topics, hits, [{ loose }]] = await Promise.all([
    stats(q, me, ids, "UTC", 7, noon(to), true), stats(q, me, [me], "UTC", 7, noon(addDays(from, -1)), true), q<{ streak: number }>(`with ${DAYS} select (count(*) filter (where done = total and day > coalesce((select max(day) from days where done < total), '-infinity')))::int as streak from days`, [[me], [to], me]), // as it was on the Sunday
    subjects(q, me, "UTC", 7, noon(to)),
    q<{ id: string; n: number }>("select to_id::text as id, count(*)::int as n from pokes where from_id = $1 and day between $2::date and $3::date group by 1 order by 2 desc, 1", [me, from, to]),
    q<{ loose: number }>("select (coalesce(sum(t.seconds), 0) / 60)::int as loose from sessions s cross join lateral (select greatest(0, least(s.planned_minutes * 60, floor(extract(epoch from coalesce(s.ended_at, s.paused_at, now()) - s.started_at) - s.paused_seconds)::int)) as seconds) t where s.user_id = $1 and s.goal_id is null and s.day between $2::date and $3::date", [me, from, to]),
  ]);
  const you = all.scores.find((s) => s.id === me)!;
  return {
    from, to, minutes: you.minutes, daily: you.daily, full: you.done, set: you.total, streak, loose, gave: hits.reduce((n, h) => n + h.n, 0), took: you.taken, hit: hits.slice(0, 20),
    before: last.scores[0]?.minutes ?? 0, place: you.rank, of: all.scores.length,
    bonked: all.scores.filter((s) => s.taken).sort((a, b) => b.taken - a.taken || a.name.localeCompare(b.name)).map((s) => ({ name: s.name, you: s.id === me, n: s.taken })), topics: topics.slice(0, 3),
  };
}
export const isQuiet = (r: Recap) => !r.minutes && !r.loose && !r.full && !r.gave && !r.took;
// Whether there's one they haven't opened, without working all of it out.
export async function recapReady(q: Query, me: string, today: string) {
  const from = mondayBefore(today);
  return (await q(`select 1 from users u where u.id = $1 and coalesce(u.recap_seen, '-infinity') < $2::date and (
    exists (select 1 from studied s join goals g on g.id = s.goal_id where g.user_id = $1 and s.seconds >= 60 and s.day between $2::date and $2::date + 6)
    or exists (select 1 from sessions s where s.user_id = $1 and s.goal_id is null and s.day between $2::date and $2::date + 6)
    or exists (select 1 from checkins c join goals g on g.id = c.goal_id where g.user_id = $1 and c.day between $2::date and $2::date + 6)
    or exists (select 1 from pokes p where (p.from_id = $1 or p.to_id = $1) and p.day between $2::date and $2::date + 6))`, [me, from])).length > 0;
}
export const sawRecap = (q: Query, me: string, today: string) => q("update users set recap_seen = $2::date where id = $1", [me, mondayBefore(today)]);

// On a story: the names this viewer may see, "you" for themself, and how many others there were.
export type Shown = Omit<Week, "hit"> & { hit: { name: string; n: number }[]; others: number };
export async function shown(q: Query, viewer: string, week: Week): Promise<Shown> {
  const names = new Map((await q<{ id: string; name: string }>(`select u.id::text, case when u.id = $1 then 'you' else u.name end as name from users u
    where u.id = any($2::bigint[]) and u.banned_at is null and (u.id = $1 or (exists (select 1 from friends f where f.user_id = $1 and f.friend_id = u.id) and ${may("u.id", "u.sees", "$1::bigint")}))`, [viewer, week.hit.map((h) => h.id)])).map((u) => [u.id, u.name]));
  const { hit, ...rest } = week, known = hit.filter((h) => names.has(h.id)).slice(0, 3);
  return { ...rest, hit: known.map((h) => ({ name: names.get(h.id)!, n: h.n })), others: hit.length - known.length };
}
