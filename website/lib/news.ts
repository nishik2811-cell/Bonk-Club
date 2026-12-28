// Everything that happened to someone, or is about to, in one list for the bell at the top. Nothing of it is stored:
// it's read from where it already is, so it's never out of step. "news_seen" is when they last pressed Read all, and "news_read" the ones they opened since.
import type { Query } from "./db.ts";
import { inDays } from "./calendar.ts";
import { dueShown, dueText } from "./classroom.ts";
import { dayFor, type Local } from "./days.ts";
import { DID, type Hit } from "./friends.ts";
import { BADGES } from "./profile.ts";

type Row = { kind: "ask" | "group" | "friend" | "hit" | "badge" | "work" | "due" | "missed" | "exam" | "plan" | "todo"; id: string; at: number; name: string; note: string | null; day: string | null; link: string | null; fresh: boolean };
export type News = { key: string; at: number; title: string; note?: string; url: string; fresh: boolean; answer: boolean };
const DAYS = 14, MOST = 60;
// $1 is the person, $2 their time zone, $3 their day. An assignment is in here once, with the last thing that happened to it: given, due within a day, or missed.
const ALL = `with me as (select news_seen, news_read from users where id = $1), every as (
  select 'ask' as kind, u.id::text as id, f.created_at as at, u.name, null as note, null as day, null as link from friendships f join users u on u.id = f.from_id where f.to_id = $1 and f.accepted_at is null and f.declined_at is null and not f.taken_back and u.banned_at is null
  union all select 'group', g.id::text, m.asked_at, g.name, null, null, null from group_members m join study_groups g on g.id = m.group_id where m.user_id = $1 and m.joined_at is null and exists (select 1 from group_members o where o.group_id = g.id and o.joined_at is not null)
  union all select 'friend', u.id::text, f.accepted_at, u.name, null, null, null from friendships f join users u on u.id = f.to_id where f.from_id = $1 and f.accepted_at is not null and u.banned_at is null
  union all select 'hit', p.id::text, p.created_at, u.name, p.kind, p.why, null from pokes p join users u on u.id = p.from_id where p.to_id = $1
  union all select 'badge', b.badge, b.earned_at, b.badge, null, null, null from badges b where b.user_id = $1
  union all select 'plan', p.id::text, p.created_at, p.goal, null, null, null from plans p where p.user_id = $1 and p.state = 'draft'
  union all select 'todo', t.id::text || '/' || extract(epoch from t.reminded_at)::bigint, t.reminded_at, t.title, null, (t.reminded_at + make_interval(mins => t.remind))::text, null from todos t where t.user_id = $1 and t.reminded_at is not null
  union all select 'exam', e.id::text, (e.day - 3)::timestamp at time zone $2, e.subject, null, e.day::text, null from exams e where e.user_id = $1 and e.day >= $3::date
  union all select case when h.due_at < now() then 'missed' when h.due_at < now() + interval '1 day' then 'due' else 'work' end, h.course_id || '/' || h.id, case when h.due_at < now() then h.due_at when h.due_at < now() + interval '1 day' then h.due_at - interval '1 day' else h.posted_at end, h.title, h.course, h.due_at::text, h.link from homework h where h.user_id = $1 and not h.hidden
), recent as (select e.*, e.at > me.news_seen and not e.kind || '-' || e.id = any(me.news_read) as fresh from every e, me where e.at <= now() and (e.at > now() - interval '${DAYS} days' or e.kind in ('ask', 'group')))`;

export const freshNews = async (q: Query, me: string, zone: Local & { time_zone: string }) => (await q<{ n: number }>(`${ALL} select count(*)::int as n from recent where fresh`, [me, zone.time_zone, dayFor(zone)]))[0].n;
export async function newsOf(q: Query, me: string, zone: Local & { time_zone: string }): Promise<News[]> {
  const today = dayFor(zone), rows = await q<Row>(`${ALL} select kind, id, (extract(epoch from at) * 1000)::float8 as at, name, note, day, link, fresh from recent order by recent.at desc, id limit ${MOST}`, [me, zone.time_zone, today]);
  return rows.map((r) => ({ key: `${r.kind}-${r.id}`, at: r.at, fresh: r.fresh, answer: r.kind === "ask" || r.kind === "group", ...say(r, zone, today) }));
}
function say(r: Row, zone: Local & { time_zone: string }, today: string): { title: string; note?: string; url: string } {
  const work = (what: string) => ({ title: `${what}: ${r.name}`, note: [r.note, r.day && dueText(dueShown(Date.parse(r.day), zone), Date.now(), zone)].filter(Boolean).join(" · "), url: r.link ?? "/todo" });
  switch (r.kind) {
    case "ask": return { title: `${r.name} wants to be friends`, url: "/friends" };
    case "group": return { title: `You're asked to join ${r.name}`, url: "/friends" };
    case "friend": return { title: `${r.name} is your friend now`, url: "/friends" };
    case "hit": return { title: `${r.name} ${DID[r.note as Hit]} you`, note: r.day ? `For ${r.day}` : undefined, url: "/today" };
    case "badge": return { title: `New badge: ${BADGES[r.name]?.name ?? r.name}`, url: "/profile" };
    case "plan": return { title: `Your plan is ready: ${r.name}`, note: "Read it through and start it", url: "/planner" };
    case "exam": return { title: `${r.name} exam`, note: inDays(r.day!, today), url: "/calendar" };
    case "todo": return { title: `Reminder: ${r.name}`, note: r.day ? new Intl.DateTimeFormat("en-GB", { timeZone: zone.time_zone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(Date.parse(r.day)) : undefined, url: "/todo" };
    case "work": return work("New assignment");
    case "due": return work("Due soon");
    case "missed": return work("Missed");
  }
}
// "until" is when the list was made, so nothing that came after it is lost.
export const readAll = (q: Query, me: string, until: number) => q("update users set news_read = '{}', news_seen = greatest(news_seen, least(now(), to_timestamp($2::float8 / 1000))) where id = $1", [me, until]);
export const readOne = (q: Query, me: string, key: string) => q(`update users set news_read = (array[$2::text] || news_read)[1:${MOST * 2}] where id = $1 and not $2::text = any(news_read)`, [me, key]);
