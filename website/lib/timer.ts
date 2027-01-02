// The study timer. One row per round; where someone is in it (studying, paused, on a break, ready for the
// next round) is always worked out from the times, so nothing has to run while they're away.
import type { Query } from "./db.ts";
import { MOST_MINUTES } from "./goals.ts";
import { may } from "./sees.ts";

export type Lengths = { focus: number; rest: number; long: number };
export type Timer = { state: "studying" | "paused" | "break" | "ready"; goal_id: string | null; subject: string; study: boolean; round: number; next: number; // study: whether its goal has a set time, so it counts as focus time
  endsAt: number; // when the round or break ends, in ms; while paused, how long is left
  length: number; // of the round or break, in ms
  room: string | null; // the timer it shares with others, see lib/together.ts
};
export const SUBJECT = 80; // letters
export const APART = 30 * 60e3; // after this long paused, or with the break over, you're not together any more
export const ROUNDS = 4, FORGET_HOURS = 3; // after this long away, counting starts again at round 1

type Row = { goal_id: string | null; subject: string | null; study: boolean; round: number; planned: number; started: number; paused: number | null; idle: number; ended: number | null; room: string | null };
export function timerState(r: Row | undefined, l: Lengths, now: number): Timer | null {
  if (!r || r.ended !== null) return null;
  const length = r.planned * 60e3, endsAt = r.started + r.idle * 1000 + length, base = { goal_id: r.goal_id, subject: r.subject ?? "", study: r.study, round: r.round, next: (r.round % ROUNDS) + 1, room: r.room };
  if (r.paused !== null) return { ...base, room: now < r.paused + APART ? r.room : null, state: "paused", endsAt: Math.max(0, endsAt - r.paused), length };
  if (now < endsAt) return { ...base, state: "studying", endsAt, length };
  const rest = (r.round % ROUNDS === 0 ? l.long : l.rest) * 60e3;
  if (now < endsAt + rest) return { ...base, state: "break", endsAt: endsAt + rest, length: rest };
  return now < endsAt + FORGET_HOURS * 3600e3 ? { ...base, room: now < endsAt + rest + APART ? r.room : null, state: "ready", endsAt: 0, length: 0 } : null;
}

const FINISHED = "paused_at is null and now() >= started_at + make_interval(secs => paused_seconds + planned_minutes * 60)";
const ms = (c: string) => `(extract(epoch from ${c}) * 1000)::float8`;
export async function setLengths(q: Query, userId: string, l: Lengths) {
  const fits = (n: number, most: number) => Number.isInteger(n) && n >= 1 && n <= most;
  if (!fits(l.focus, 120) || !fits(l.rest, 60) || !fits(l.long, 90)) return false;
  await q("update users set focus_minutes = $2, break_minutes = $3, long_break_minutes = $4 where id = $1", [userId, l.focus, l.rest, l.long]);
  return true;
}

// The database's clock decides, and is sent along, so a phone with the wrong time still counts right.
export type TimerNow = { id: string; timer: Timer | null; now: number; lengths: Lengths };
export async function timersNow(q: Query, viewer: string, ids: string[]): Promise<TimerNow[]> {
  const rows = await q<Row & Lengths & { id: string; now: number }>(
    `select u.id::text, u.focus_minutes as focus, u.break_minutes as rest, u.long_break_minutes as "long", ${ms("now()")} as now, s.goal_id::text, case when ${may("u.id", "g.sees", "$2::bigint")} then s.subject end as subject, g.target_minutes is not null as study, s.round, s.room::text,
       s.planned_minutes as planned, ${ms("s.started_at")} as started, ${ms("s.paused_at")} as paused, s.paused_seconds as idle, ${ms("s.ended_at")} as ended
     from users u left join lateral (select * from sessions where user_id = u.id and started_at is not null order by started_at desc, id desc limit 1) s on true
     left join goals g on g.id = s.goal_id
     where u.id = any($1::bigint[])`, [ids, viewer]);
  return rows.map((r) => {
    const lengths = { focus: r.focus, rest: r.rest, long: r.long };
    return { id: r.id, timer: r.started !== null ? timerState(r, lengths, r.now) : null, now: r.now, lengths };
  });
}
export const timerKey = (t: Timer | null) => (t ? [t.state, t.round, Math.round(t.endsAt)].join() : ""); // changes whenever the clock should
export const timerNow = async (q: Query, userId: string) => (await timersNow(q, userId, [userId]))[0];

const cleanName = (s: string) => s.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, SUBJECT);
// The round somebody else in the room is in, if one is going. Starting or carrying on in a room means joining that one, so everybody ends together.
export async function ahead(q: Query, userId: string, room: string | null | undefined) {
  if (!room) return null;
  const ends = "s.started_at + make_interval(secs => s.paused_seconds + s.planned_minutes * 60)";
  return (await q<{ id: string; ends: number; left: number; round: number; name: string }>(`select ${ms(ends)} as ends, extract(epoch from ${ends} - now())::float8 as left, s.round, u.id::text, u.name from sessions s join users u on u.id = s.user_id
    where s.room = $1 and s.user_id <> $2 and s.open and s.paused_at is null and u.banned_at is null and now() < ${ends} - interval '5 seconds' order by 1 desc limit 1`, [room, userId]))[0] ?? null;
}
// A shorter round for someone who comes in late: whole minutes, and the odd seconds taken off the pause, so it ends when the others' does.
const LATE = (minutes: string, ends: string, since: string) => `(round(${ends}::float8 / 1000 - extract(epoch from ${since})) - ${minutes} * 60)::int`;
export async function startRound(q: Query, userId: string, today: string, goalId: string, subject: string, room?: string | null) {
  const [{ timer, lengths }, with_] = await Promise.all([timerNow(q, userId), ahead(q, userId, room)]), planned = with_ ? Math.max(1, Math.ceil(with_.left / 60)) : lengths.focus;
  await q(`update sessions set open = false where user_id = $1 and open and ${FINISHED}`, [userId]);
  // By the goal's line, not the version: the page may still be showing yesterday's.
  // Only one can be open per person: the database refuses a second, even from two taps at once.
  const name = cleanName(subject), round = with_?.round ?? (timer ? timer.next : 1), ends = with_?.ends ?? null, late = (n: number, e: number) => `case when $${e}::float8 is null then 0 else ${LATE(`$${n}::int`, `$${e}`, "now()")} end`;
  if (!goalId) return (await q(`insert into sessions (user_id, day, subject, round, planned_minutes, started_at, open, room, paused_seconds) values ($1, $2::date, nullif($3, ''), $4, $5::int, now(), true, $6::bigint, ${late(5, 7)}) on conflict (user_id) where open do nothing returning id`, [userId, today, name, round, planned, room ?? null, ends])).length > 0;
  const made = await q(
    `insert into sessions (goal_id, user_id, day, subject, round, planned_minutes, started_at, open, room, paused_seconds)
     select g.id, g.user_id, $3::date, coalesce(nullif($4, ''), case when g.target_minutes is null then left(g.title, 40) end), $5, $6::int, now(), true, $7::bigint, ${late(6, 8)} from goals g
     where g.user_id = $1 and coalesce(g.line, g.id) = (select coalesce(line, id) from goals where id = $2) and g.starts_on <= $3::date and (g.ends_on is null or g.ends_on >= $3::date)
     on conflict (user_id) where open do nothing returning id`,
    [userId, goalId, today, name, round, planned, room ?? null, ends]);
  return made.length > 0;
}
// What the notch offers to start: the last one timed first, with its subject if that was today, then study goals before the rest.
export const studyGoals = (q: Query, userId: string, today: string) => q<{ id: string; title: string; subject: string; studied: boolean; study: boolean }>(
  `select g.id::text, g.title, coalesce(case when l.day = $2::date then l.subject end, '') as subject, l.day is not null as studied, g.target_minutes is not null as study from goals g
   left join lateral (select s.day, s.subject, s.started_at from sessions s join goals o on o.id = s.goal_id where s.user_id = $1 and s.started_at is not null and coalesce(o.line, o.id) = coalesce(g.line, g.id) order by s.started_at desc limit 1) l on true
   where g.user_id = $1 and g.starts_on <= $2::date and (g.ends_on is null or g.ends_on >= $2::date) order by l.started_at desc nulls last, g.target_minutes is null, g.id limit 3`, [userId, today]);
// Started without a name, on the site or in Desk Cat: "Session 1", then 2, until it's renamed. The gym keeps its own name.
const NEW = "^(?:New s|S)ession (\\d{1,4})$"; // they used to be called "New session 1"
export const newName = async (q: Query, userId: string, day: string, goal: string) => (await q<{ name: string }>(
  `select 'Session ' || coalesce((select max(substring(subject from '${NEW}')::int) from sessions where user_id = $1 and day = $2::date), 0) + 1 as name where $3 = '' or exists (select 1 from goals where id::text = $3 and user_id = $1 and target_minutes is not null)`, [userId, day, goal]))[0]?.name ?? "";
// What it was called, if the last thing today had no goal.
export const lastLoose = async (q: Query, userId: string, today: string) => (await q<{ goal_id: string | null; subject: string | null }>("select goal_id, subject from sessions where user_id = $1 and started_at is not null and day = $2::date order by started_at desc, id desc limit 1", [userId, today])).flatMap((s) => (s.goal_id === null ? [s.subject ?? ""] : []))[0] ?? null;
// The goal picked in Desk Cat ("0" for none of them), or whatever was timed last. With nothing to go on it's a session of its own: Start always starts.
// A goal that is only ticked off never starts by itself the first time.
export async function startFrom(q: Query, userId: string, today: string, goal?: string) {
  if (goal && goal !== "0") return void (await startRound(q, userId, today, goal, await newName(q, userId, today, goal)));
  const g = goal ? undefined : await lastWas(q, userId, today);
  await startRound(q, userId, today, g?.id ?? "", g ? g.subject : await newName(q, userId, today, ""));
}
export async function lastWas(q: Query, userId: string, today: string) {
  const loose = await lastLoose(q, userId, today);
  return loose === null ? (await studyGoals(q, userId, today)).find((g) => g.studied || g.study) : { id: "", subject: loose };
}
// The next round carries on with the same goal and subject.
export async function nextRound(q: Query, userId: string, today: string) {
  const { timer: t } = await timerNow(q, userId);
  if (t) await startRound(q, userId, today, t.goal_id ?? "", t.subject, t.room);
}
// Or a new session: round 1 again, with a number of its own, for the same goal and with the same friends.
export async function newSession(q: Query, userId: string, today: string) {
  const { timer: t } = await timerNow(q, userId);
  if (t?.state !== "break" && t?.state !== "ready") return;
  await stopRounds(q, userId);
  const start = async (goal: string) => startRound(q, userId, today, goal, await newName(q, userId, today, goal), t.room);
  if (!(await start(t.goal_id ?? "")) && t.goal_id) await start(""); // that goal may be gone by now
}
export const pauseRound = (q: Query, userId: string) => q(`update sessions set paused_at = now() where user_id = $1 and open and paused_at is null and not (${FINISHED})`, [userId]);
export async function resumeRound(q: Query, userId: string) {
  const { timer: t } = await timerNow(q, userId), with_ = t?.state === "paused" ? await ahead(q, userId, t.room) : null;
  if (with_ && with_.round === t!.round) { // the others went on: their end is this one's too. In a later round already, this one is finished alone first
    const done = "greatest(1, ceil(($2::float8 / 1000 - extract(epoch from started_at) - paused_seconds - extract(epoch from now() - paused_at)) / 60))::int";
    return q(`update sessions set planned_minutes = ${done}, paused_seconds = ${LATE(done, "$2", "started_at")}, paused_at = null where user_id = $1 and open and paused_at is not null`, [userId, with_.ends]);
  }
  return q("update sessions set paused_seconds = paused_seconds + extract(epoch from now() - paused_at)::int, paused_at = null, room = $2::bigint where user_id = $1 and open and paused_at is not null", [userId, t?.room ?? null]);
}
// Ending early keeps the minutes done so far.
export const endRound = (q: Query, userId: string) => q(`update sessions set ended_at = coalesce(paused_at, now()), paused_at = null, open = false where user_id = $1 and open and not (${FINISHED})`, [userId]);
// Leaving during a break, or not wanting another round: the finished round stays counted in full.
export const stopRounds = (q: Query, userId: string) =>
  q(`update sessions set ended_at = started_at + make_interval(secs => paused_seconds + planned_minutes * 60), open = false
     where id = (select id from sessions where user_id = $1 and started_at is not null order by started_at desc, id desc limit 1) and ended_at is null and ${FINISHED}`, [userId]);

// Forgot the timer: today's time, typed in afterwards. For a goal, or for anything at all, like a round.
export async function addTime(q: Query, userId: string, today: string, goalId: string, subject: string, minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 1) return false;
  return (await q(`insert into sessions (goal_id, user_id, day, subject, added_minutes) select g.id, $1::bigint, $3::date, nullif($4, ''), $5::int
    from (select 1) x left join goals g on g.user_id = $1 and coalesce(g.line, g.id) = (select coalesce(line, id) from goals where id::text = $2) and g.starts_on <= $3::date and (g.ends_on is null or g.ends_on >= $3::date)
    where ($2 = '' or g.id is not null) and coalesce((select sum(seconds) / 60 from timed where user_id = $1 and day = $3::date), 0) + $5::int <= $6::int returning 1`, [userId, goalId, today, cleanName(subject), minutes, MOST_MINUTES])).length > 0;
}

// Its time goes with it. The one that's going now stops.
export const removeRound = async (q: Query, userId: string, day: string, id: string) => (await q("delete from sessions where id = $3 and user_id = $1 and day = $2::date returning 1", [userId, day, id])).length > 0;
// Rounds that carried on from the same "Session 1" are one session, so they're renamed together.
// "goal" also moves its time to another goal, or to none with "".
export async function renameRound(q: Query, userId: string, day: string, id: string, name: string, goal?: string) {
  const to = cleanName(name);
  return !!to && (await q(`update sessions s set subject = $4, goal_id = case when $5::text is null then s.goal_id when $5 = '' then null else (select g.id from goals g where g.id::text = $5 and g.user_id = $1) end from sessions o where o.id = $3 and o.user_id = $1 and o.day = $2::date and s.user_id = $1 and s.day = o.day
    and (s.id = o.id or (o.subject ~ '${NEW}' and s.subject = o.subject)) and (coalesce($5, '') = '' or exists (select 1 from goals g where g.id::text = $5 and g.user_id = $1)) returning 1`, [userId, day, id, to, goal ?? null])).length > 0;
}
// Everything timed or typed in for a day, in minutes: what today's sessions add up to, the one going now included.
export const focusedOn = async (q: Query, userId: string, day: string) => (await q<{ minutes: number }>("select (coalesce(sum(seconds), 0) / 60)::int as minutes from timed where user_id = $1 and day = $2::date", [userId, day]))[0].minutes;
export const todaysRounds = (q: Query, userId: string, day: string) => q<{ id: string; line: string | null; title: string; subject: string; study: boolean; minutes: number; at: string }>(
  `select s.id::text, coalesce(g.line, g.id)::text as line, coalesce(g.title, 'Focus session') as title, coalesce(s.subject, '') as subject, g.target_minutes is not null as study, coalesce(to_char(s.started_at at time zone u.time_zone, 'HH24:MI'), 'by hand') as at,
     coalesce(s.added_minutes, greatest(0, least(s.planned_minutes * 60, extract(epoch from coalesce(s.ended_at, s.paused_at, now()) - s.started_at) - s.paused_seconds)) / 60)::int as minutes
   from sessions s left join goals g on g.id = s.goal_id join users u on u.id = s.user_id where s.user_id = $1 and s.day = $2::date order by s.id desc`, [userId, day]);
