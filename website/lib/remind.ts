// Reminders for to-dos with a time. There's no server that's always on, so each one waits as a message in Vercel's queue and
// wakes the site at the right minute. "remind_at" is the one that's waiting; a message for any other time is an old one.
import { send as post } from "@vercel/queue"; // not its "Queue": Vercel only lets some projects use that one
import { dueText } from "./classroom.ts";
import type { Query } from "./db.ts";
import { tell } from "./push.ts";

export type Waiting = { todo: string; at: number }; // at: when to remind, in ms
export const TOPIC = "reminders", LONGEST = 6 * 86400; // seconds. The queue keeps a message for 7 days, so one further off is passed on along the way

// ponytail: a message stays with the version of the site that sent it, so that one has to exist until the reminder is out. A daily job could send them instead.
async function wait(m: Waiting) {
  const seconds = Math.min(LONGEST, Math.max(0, Math.ceil((m.at - Date.now()) / 1000)));
  if (process.env.VERCEL) await post(TOPIC, m, { delaySeconds: seconds, retentionSeconds: LONGEST + 86400 });
  // ponytail: on your own computer a timer does. One that's waiting is lost when the site restarts, until its to-do is saved again.
  else setTimeout(() => void import("./db.ts").then(({ query }) => fire(query, m)).catch((e) => console.error("[remind]", e)), seconds * 1000).unref();
}

// Works out the next reminder of each of their to-dos after "from", and sends off the ones that changed. So it's right after any change.
const NEXT = `with next as (select t.id, min(x.at) as at from todos t join users u on u.id = t.user_id
    cross join generate_series(greatest(t.day, $2::timestamptz::date - 2)::timestamp, (case when t.days = 0 then t.day else least(t.until, greatest(t.day, $2::timestamptz::date) + 10) end)::timestamp, '1 day') d
    cross join lateral (select ((d::date + case when extract(hour from t.at) < u.day_ends then 1 else 0 end) + t.at) at time zone u.time_zone - make_interval(mins => t.remind) as at) x -- 1am is still the night of that day
    where t.user_id = $1 and t.remind is not null and t.at is not null and t.done_on is null and x.at > $2::timestamptz and (t.days = 0 or t.days & (1 << (extract(isodow from d)::int - 1)) > 0)
      and not exists (select 1 from todo_ticks k where k.todo_id = t.id and k.day = d::date) group by t.id)
  update todos t set remind_at = n.at from todos o left join next n on n.id = o.id where t.id = o.id and o.user_id = $1 and t.remind_at is distinct from n.at returning t.id::text as todo, (extract(epoch from t.remind_at) * 1000)::float8 as at`;
export async function arm(q: Query, me: string, from = Date.now(), send = wait) {
  const all = (await q<{ todo: string; at: number | null }>(NEXT, [me, new Date(from).toISOString()])).filter((m): m is Waiting => m.at !== null);
  try { await Promise.all(all.map((m) => send(m))); }
  catch (e) { await q("update todos set remind_at = null where id = any($1::bigint[])", [all.map((m) => m.todo)]); throw e; } // so the next change tries again
}

// The queue can deliver a message twice. Whoever takes "remind_at" away first sends it, so it only ever goes out once.
export async function fire(q: Query, m: Waiting, by = tell, send = wait, now = Date.now()) {
  if (!/^\d{1,18}$/.test(m?.todo) || !Number.isFinite(m?.at)) return;
  const here = "id = $1 and remind_at = to_timestamp($2::float8 / 1000)";
  if (m.at > now) { if ((await q(`select 1 from todos where ${here}`, [m.todo, m.at])).length) await send(m); return; }
  const [t] = await q<{ me: string; title: string; before: number; time_zone: string; day_ends: number }>(`update todos t set reminded_at = t.remind_at, remind_at = null from users u where u.id = t.user_id and t.${here} returning t.user_id::text as me, t.title, t.remind as before, u.time_zone, u.day_ends`, [m.todo, m.at]);
  if (!t) return;
  await arm(q, t.me, Math.max(now, m.at), send).catch((e) => console.error("[remind]", e)); // the next day's, if it has one
  await by(q, t.me, { title: t.title, body: dueText(m.at + t.before * 60e3, m.at, t), url: "/todo", tag: `todo-${m.todo}` }, undefined, true);
}
