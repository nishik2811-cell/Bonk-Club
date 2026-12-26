// Focusing with friends. Nobody runs it: whoever starts the next round first sets when it ends, and the others come along when they press.
// So nobody can pause someone else's timer, and nobody gets minutes while they're away.
import type { Query } from "./db.ts";
import { friendIds, type Someone } from "./friends.ts";
import { PICTURE } from "./picture.ts";
import { may } from "./sees.ts";
import { ahead, endRound, lastWas, newName, startRound, timerNow, timersNow, type Timer } from "./timer.ts";

export const MOST_TOGETHER = 10;
const FRESH = "c.at > now() - interval '3 hours'"; // a round nobody ended is forgotten after that long too
export type Around = Someone & { state: Timer["state"]; left: number; round: number }; // left: minutes
// others: how many more there are who aren't friends of yours. ahead: a round to join, once yours is over; whose it is only if you're friends.
export type Together = { people: Around[]; others: number; ahead: { name: string | null; round: number; left: number } | null };

const minutesLeft = (t: Timer, now: number) => (t.state === "ready" ? 0 : Math.max(1, Math.ceil((t.state === "paused" ? t.endsAt : t.endsAt - now) / 60e3)));
// These people as they are now, without the ones who have no timer.
async function around(q: Query, me: string, ids: string[]): Promise<Around[]> {
  if (!ids.length) return [];
  const [people, timers] = await Promise.all([q<Someone>(`select u.id::text, u.name, u.username, ${PICTURE} from users u where u.id = any($1::bigint[]) and u.banned_at is null order by u.name, u.id`, [ids]), timersNow(q, me, ids)]);
  return people.flatMap((p) => { const t = timers.find((x) => x.id === p.id)!; return t.timer ? [{ ...p, state: t.timer.state, round: t.timer.round, left: minutesLeft(t.timer, t.now) }] : []; });
}
const inRoom = async (q: Query, me: string, room: string) =>
  (await timersNow(q, me, (await q<{ id: string }>("select distinct user_id::text as id from sessions where room = $1 and started_at > now() - interval '1 day'", [room])).map((r) => r.id))).filter((t) => t.timer?.room === room).map((t) => t.id);
export async function together(q: Query, me: string, timer: Timer | null): Promise<Together> {
  if (!timer?.room) return { people: [], others: 0, ahead: null };
  const [ids, mates, lead] = await Promise.all([inRoom(q, me, timer.room), friendIds(q, me), timer.state === "studying" ? null : ahead(q, me, timer.room)]);
  const people = await around(q, me, ids.filter((x) => mates.includes(x)));
  return { people, others: ids.filter((x) => x !== me).length - people.length, ahead: lead && { name: mates.includes(lead.id) ? lead.name : null, round: lead.round, left: Math.ceil(lead.left / 60) } };
}

const REAL = "select f.friend_id::text as id from friends f join users u on u.id = f.friend_id where f.user_id = $1 and u.bot_at is null"; // a bot can't answer
// Whose timer you may join: whoever lets you see how they're doing, and whoever asked you along.
const OPEN = (id: string, sees: string) => `(${may(id, sees, "$1::bigint")} or exists (select 1 from calls c where c.from_id = ${id} and c.to_id = $1 and not c.over and ${FRESH}))`;
export type Company = Someone & { asked: boolean; now: Around | null };
// Your friends, for asking them along or joining the ones who are at it already.
export async function company(q: Query, me: string): Promise<Company[]> {
  const people = await q<Someone & { asked: boolean; open: boolean }>(`select u.id::text, u.name, u.username, ${PICTURE}, exists (select 1 from calls c where c.from_id = $1 and c.to_id = u.id and (c.declined or not c.over) and ${FRESH}) as asked, ${OPEN("u.id", "u.sees")} as open
    from users u where u.id::text in (${REAL}) order by u.name, u.id`, [me]);
  const now = await around(q, me, people.filter((p) => p.open).map((p) => p.id));
  return people.map(({ open: _, ...p }) => ({ ...p, now: now.find((x) => x.id === p.id && x.state !== "ready") ?? null }));
}
// Joins whatever round they're in, for your own goal. When they're on a break, you start the next one and they can come along.
export async function join(q: Query, me: string, today: string, them: string): Promise<boolean> {
  if (!(await q(`select 1 from (${REAL}) x join users u on u.id::text = x.id where x.id = $2 and ${OPEN("u.id", "u.sees")}`, [me, them])).length) return false;
  const [mine, theirs] = await Promise.all([timerNow(q, me), timerNow(q, them)]);
  if (!theirs.timer || theirs.timer.state === "ready") return false;
  if (mine.timer?.state === "studying" && mine.timer.room && mine.timer.room === theirs.timer.room) return true;
  const [{ room }] = await q<{ room: string }>("update sessions set room = coalesce($2::bigint, id) where id = (select id from sessions where user_id = $1 and started_at is not null order by started_at desc, id desc limit 1) returning room::text", [them, theirs.timer.room]);
  if ((await inRoom(q, me, room)).filter((x) => x !== me).length >= MOST_TOGETHER) return false;
  const what = mine.timer ? { id: mine.timer.goal_id ?? "", subject: mine.timer.subject } : await lastWas(q, me, today) ?? { id: "", subject: "" };
  await endRound(q, me); // the minutes so far are kept
  const start = async (goal: string, name: string) => startRound(q, me, today, goal, name || (await newName(q, me, today, goal)), room);
  const ok = (await start(what.id, what.subject)) || (what.id !== "" && (await start("", what.subject))); // that goal may be gone by now
  if (ok) await q("delete from calls where (from_id = $1 and to_id = $2) or from_id = $2 and to_id = $1", [them, me]);
  return ok;
}

// Gives back who to tell: everyone newly asked, but nobody twice in ten minutes, and nobody who said no for as long as that lasts.
export async function call(q: Query, me: string, ids: string[]): Promise<string[]> {
  if (!ids.length || !(await timerNow(q, me)).timer) return [];
  const old = "c.at < now() - interval '10 minutes'";
  return (await q<{ id: string; tell: boolean }>(`insert into calls as c (from_id, to_id) select $1, x.id::bigint from (${REAL}) x where x.id = any($2::text[]) limit ${MOST_TOGETHER}
    on conflict (from_id, to_id) do update set at = case when ${old} then now() else c.at end, over = false, declined = false where not (${FRESH}) or (c.over and not c.declined)
    returning to_id::text as id, at = now() as tell`, [me, ids])).filter((r) => r.tell).map((r) => r.id);
}
export const hangUp = (q: Query, me: string) => q("update calls set over = true where from_id = $1 and not over", [me]); // when their timer is over
export const notNow = (q: Query, me: string, them: string) => q("update calls set declined = true where from_id = $2 and to_id = $1", [me, them]);
// Who's asking, for as long as they're still there. Never in the middle of a round of your own.
export async function calling(q: Query, me: string, timer: Timer | null): Promise<Around[]> {
  if (timer?.state === "studying") return [];
  const ids = (await q<{ id: string }>(`select c.from_id::text as id from calls c join friends f on f.user_id = c.to_id and f.friend_id = c.from_id where c.to_id = $1 and not c.declined and not c.over and ${FRESH} order by c.at desc limit 5`, [me])).map((r) => r.id);
  if (!ids.length) return [];
  const mates = timer?.room ? await inRoom(q, me, timer.room) : [];
  return (await around(q, me, ids.filter((x) => !mates.includes(x)))).filter((x) => x.state !== "ready");
}
