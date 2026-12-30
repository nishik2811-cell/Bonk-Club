// Exams, one-off things to do, and one view of everything that has a date. Only the person themself ever sees any of this.
import type { Query } from "./db.ts";
import { aimsOf } from "./aims.ts";
import { dueShown, homeworkOf } from "./classroom.ts";
import { addDays, dayFor, daysOf, EVERY_DAY, isDate, isLate, isSpan, REMINDERS, timeOf, weekday, zoneOf, type Local } from "./days.ts";
import { cleanColor, named, type Color } from "./named.ts";
import { activePlans, onCalendar, place, plain, rearrange, topicsOf } from "./plan.ts";

export type Feel = 1 | 2 | 3; // easy, okay, hard
export type ExamInput = { subject: string; day: string; at: string | null; feel: Feel; parts: string; color: Color };
export type Exam = ExamInput & { id: string; planned: boolean };
// days: the weekdays it comes back on, 0 for once. One on several days in a row is every day "until" the last, so each has its own tick.
export type Todo = { id: string; title: string; day: string | null; done: boolean; color: Color; days: number; from: string | null; until: string | null; at: string | null; ends: string | null; remind: number | null; night: boolean; hidden: boolean }; // hidden: not on their calendar. night: after midnight, before their day is over
export type When = { until?: string; at?: string; ends?: string; remind?: string; hidden?: boolean; repeat?: number; on?: string }; // repeat: its weekdays, or 0. on: the day it was opened on
export type Entry = { day: string; kind: "exam" | "todo" | "homework" | "aim" | "plan"; id: string; title: string; note: string; color?: Color; link?: string | null; done?: boolean; repeats?: boolean };
export type Row = { title: string; day: string | null; at: string | null; remind: number | null }; // one line of a list that's added in one go
export const MOST_EXAMS = 30, MOST_TODOS = 100;

export { isDate };
const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
export const near = (d: string, today: string) => isDate(d) && d >= addDays(today, -366) && d <= addDays(today, 5 * 366);

export function cleanExam(d: { subject: string; day: string; at: string; feel: number; parts: string; color?: string }, today: string): ExamInput | string {
  const subject = plain(d.subject, 60);
  if (!subject) return "Which subject is the exam in?";
  if (!near(d.day, today)) return `Pick the date of the ${subject} exam.`;
  if (d.at && !isTime(d.at)) return `Check the time of the ${subject} exam.`;
  return { subject, day: d.day, at: d.at || null, feel: ([1, 2, 3].includes(d.feel) ? d.feel : 2) as Feel, parts: plain(d.parts, 160), color: cleanColor(d.color, "orange") };
}
export const examsOf = (q: Query, me: string, from: string) => q<Exam>(`select e.id::text, e.subject, e.day::text, to_char(e.at, 'HH24:MI') as at, e.feel, e.parts, e.color,
    exists (select 1 from plan_days d join plans p on p.id = d.plan_id where d.exam_id = e.id and p.state in ('active', 'draft')) as planned
  from exams e where e.user_id = $1 and e.day >= $2::date order by e.day, e.at nulls last, e.id`, [me, from]);
export async function saveExam(q: Query, me: string, today: string, id: string | null, e: ExamInput) {
  const v = [me, e.subject, e.day, e.at, e.feel, e.parts, e.color];
  const done = id ? await q("update exams set subject = $2, day = $3::date, at = $4::time, feel = $5, parts = $6, color = $7 where id = $8 and user_id = $1 returning id::text", [...v, id])
    : await q("insert into exams (user_id, subject, day, at, feel, parts, color) select $1, $2, $3::date, $4::time, $5, $6, $7 where (select count(*) from exams where user_id = $1 and day >= $8::date) < $9 returning id::text", [...v, today, MOST_EXAMS]);
  if (id && done.length) await rearrange(q, me, today); // a new date moves the plan along with it
  return (done[0]?.id as string | undefined) ?? false;
}
export async function removeExam(q: Query, me: string, today: string, id: string) {
  await q("delete from exams where id = $2 and user_id = $1", [me, id]);
  await rearrange(q, me, today);
}

// Every time a repeating one comes up from $2 to $3.
const MORE = "color, days, day::text as from, until::text, to_char(at, 'HH24:MI') as at, to_char(ends, 'HH24:MI') as ends, remind, off_calendar as hidden, coalesce(extract(hour from at) < (select day_ends from users where id = $1), false) as night", ONCE = `select id::text, title, day::text, done_on is not null as done, ${MORE} from todos where user_id = $1 and days = 0`;
const TIMES = `select t.id::text, t.title, d::date::text as day, exists (select 1 from todo_ticks k where k.todo_id = t.id and k.day = d::date) as done, t.color, t.days, t.day::text as from, t.until::text, to_char(t.at, 'HH24:MI') as at, to_char(t.ends, 'HH24:MI') as ends, t.remind, t.off_calendar as hidden, coalesce(extract(hour from t.at) < (select day_ends from users where id = $1), false) as night
  from todos t cross join generate_series(greatest(t.day, $2::date)::timestamp, least(t.until, $3::date)::timestamp, '1 day') d where t.user_id = $1 and not exists (select 1 from todo_ticks k where k.todo_id = t.id and k.day = d::date and k.skipped) and t.days & (1 << (extract(isodow from d)::int - 1)) > 0`;
export const repeatsOf = (q: Query, me: string, from: string, to: string) => q<Todo>(`${TIMES} order by d, t.id`, [me, from, to]);
// What's still to do and what was ticked off today. With a day, also everything on that day, done or not.
export async function todosOf(q: Query, me: string, today: string, day?: string) {
  const [once, again] = await Promise.all([q<Todo>(`${ONCE} and (done_on is null or done_on = $2::date or day = $3::date) order by day nulls last, at nulls last, id`, [me, today, day ?? null]), q<Todo>(`${TIMES} order by t.id`, [me, day ?? today, day ?? today])]);
  return byTime([...again, ...once]);
}
// Whatever has a time goes by it, after what doesn't. 1am comes last: it's the night of that day.
const order = (t: { at: string | null; night: boolean }) => t.at && Number(t.night) + t.at || "";
export const byTime = <T extends { at: string | null; night: boolean }>(all: T[]) => [...all].sort((a, b) => order(a).localeCompare(order(b)));
// What today's number counts: goals, and to-dos that are for today, late or ticked today. The streak only ever looks at goals.
export const countToday = (goals: { done: boolean }[], todos: Pick<Todo, "day" | "done">[], today: string) => [...goals, ...todos.filter((t) => t.done || (t.day && t.day <= today))].map((x) => x.done);
// What they had to do on days that are over. One done early is on the day it was done.
export async function pastTodos(q: Query, me: string, from: string, to: string) {
  const [once, again] = await Promise.all([q<Todo & { on: string }>(`select x.*, least(x.day::date, x.ticked)::text as on from (${ONCE.replace(" from todos", ", done_on as ticked from todos")}) x where least(x.day::date, x.ticked) between $2::date and $3::date order by x.id::bigint`, [me, from, to]), repeatsOf(q, me, from, to)]);
  return byTime([...again.map((t) => ({ ...t, on: t.day! })), ...once]);
}
// The first day they had anything here, so nobody is sent looking further back.
export const firstDay = async (q: Query, me: string) => (await q<{ day: string | null }>("select least((select min(starts_on) from goals where user_id = $1), (select min(least(day, done_on)) from todos where user_id = $1))::text as day", [me]))[0].day;
// The topics of their plans that were ticked off on those days.
export const pastTopics = (q: Query, me: string, from: string, to: string) => q<{ plan: string; line: string; goal: string; n: number; topic: string; on: string }>(
  "select p.id::text as plan, p.goal_id::text as line, p.goal, d.n, d.topic, d.done_on::text as on from plan_days d join plans p on p.id = d.plan_id where p.user_id = $1 and p.state = 'active' and d.done_on between $2::date and $3::date order by d.plan_id, d.n", [me, from, to]);

const lasts = (at: string, ends: string) => (Date.parse(`2000-01-01T${ends}Z`) - Date.parse(`2000-01-01T${at}Z`)) / 60e3 + (ends < at ? 1440 : 0); // minutes
// The parts of a to-do that are up to them: its last day if it has several, a time, and a reminder. "weekly" ones keep their days.
function cleanWhen(day: string, w: When, today: string, weekly: boolean) {
  const until = !weekly && w.until && w.until !== day ? w.until : null, at = w.at || null, ends = w.ends || null, remind = w.remind ? Number(w.remind) : null;
  if (day && !near(day, today)) return "Check the date.";
  if (until && !day) return "Pick the first day too.";
  if (until && !near(until, today)) return "Check the last day.";
  if (until && until < day) return "The last day is before the first one.";
  if ((at && !isTime(at)) || (ends && !isTime(ends))) return "Check the time.";
  if (ends && !at) return "Pick a start time too.";
  if (ends === at && at) return "It ends at the time it starts. Pick a later end.";
  if (ends && ends < at! && lasts(at!, ends) > 720) return "The end is before the start. Check AM and PM."; // 22:00 to 01:00 is fine
  if (at && !day && !weekly) return "Pick a day for that time.";
  if (remind !== null && !REMINDERS.some(([m]) => m === remind)) return "Pick when to be reminded.";
  if (remind !== null && !at) return "Pick a time, so the reminder knows when to come.";
  return { until, at, ends, remind, hidden: w.hidden === true };
}
export async function addTodo(q: Query, me: string, title: string, day: string, today: string, days = 0, when: When = {}) {
  const words = plain(title, 120);
  if (!words) return "Type what needs doing.";
  const w = cleanWhen(day, when, today, days > 0);
  if (typeof w === "string") return w;
  const made = await q("insert into todos (user_id, title, day, days, until, at, remind, ends, off_calendar) select $1, $2, $3::date, $5, $6::date, $7::time, $8, $9::time, $10 where (select count(*) from todos where user_id = $1 and done_on is null and (until is null or until >= current_date)) < $4 returning id", [me, words, day || (days ? today : null), MOST_TODOS, w.until ? EVERY_DAY : days, w.until, w.at, w.remind, w.ends, w.hidden]);
  return made.length ? undefined : `That's ${MOST_TODOS} things to do. Finish or remove some first.`;
}
// A whole list in one go: all of it or, if one line is wrong, none. What's already on their list for that day isn't added again.
export async function addTodos(q: Query, me: string, rows: Row[], today: string, hidden: boolean): Promise<{ added: number; there: number } | string> {
  const all: object[] = [];
  for (const r of rows) {
    const title = plain(r.title, 120), w = cleanWhen(r.day ?? "", { at: r.at ?? "", remind: r.remind === null ? "" : String(r.remind), hidden }, today, false);
    if (!title) return "One of them has no name. Type one, or untick it.";
    if (typeof w === "string") return `“${title}”: ${w}`;
    all.push({ title, day: r.day || null, at: w.at, remind: w.remind });
  }
  if (!all.length) return "Tick at least one to add.";
  const [n] = await q<{ added: number; fresh: number }>(`with r as (select distinct on (lower(title), day, at) * from jsonb_to_recordset($2::text::jsonb) as x(title text, day date, at time, remind int)),
    n as (select r.* from r where not exists (select 1 from todos t where t.user_id = $1 and t.days = 0 and lower(t.title) = lower(r.title) and t.day is not distinct from r.day and t.at is not distinct from r.at)),
    made as (insert into todos (user_id, title, day, at, remind, off_calendar) select $1, title, day, at, remind, $4 from n
      where (select count(*) from todos where user_id = $1 and done_on is null and (until is null or until >= current_date)) + (select count(*) from n) <= $3 order by day nulls last, at nulls first returning 1)
    select (select count(*) from made)::int as added, (select count(*) from n)::int as fresh`, [me, JSON.stringify(all), MOST_TODOS, hidden]);
  // One that was there but kept off the calendar comes onto it, or it would seem lost.
  if (!hidden && n.added === n.fresh && n.added < all.length) await q("update todos t set off_calendar = false from jsonb_to_recordset($2::text::jsonb) as r(title text, day date, at time) where t.user_id = $1 and t.off_calendar and t.days = 0 and lower(t.title) = lower(r.title) and t.day = r.day and t.at is not distinct from r.at", [me, JSON.stringify(all)]);
  return n.added < n.fresh ? `That's more than ${MOST_TODOS} things to do. Untick some, or finish or remove others first.` : { added: n.added, there: all.length - n.added };
}
// A repeating one is ticked for the day it's on, so it's back next time.
export async function tickTodo(q: Query, me: string, today: string, id: string, done: boolean, day: string | null = null) {
  await q("update todos set done_on = case when $3::boolean then $4::date end where id = $2 and user_id = $1 and days = 0", [me, id, done, today]);
  if (!day) return;
  if (!done) await q("delete from todo_ticks k using todos t where t.id = k.todo_id and t.id = $2 and t.user_id = $1 and k.day = $3::date", [me, id, day]);
  else await q("insert into todo_ticks (todo_id, day) select id, $3::date from todos where id = $2 and user_id = $1 and day <= $3::date and days & (1 << (extract(isodow from $3::date)::int - 1)) > 0 on conflict do nothing", [me, id, day]);
}
export async function saveTodo(q: Query, me: string, today: string, id: string, title: string, day: string, when: When) {
  const [was] = await q<Pick<Todo, "days" | "until" | "from">>("select days, day::text as from, until::text from todos where id = $2 and user_id = $1", [me, id]), words = plain(title, 120);
  if (!was) return "That isn't on your list any more.";
  if (!words) return "Type what needs doing.";
  const before = isSpan(was) ? 0 : was.days, weekly = when.repeat ?? before, w = cleanWhen(weekly ? "" : day, when, today, weekly > 0); // the weekdays it came back on, and will
  if (typeof w === "string") return w;
  if (weekly && weekly === before) return void (await q("update todos set title = $3, at = $4::time, remind = $5, ends = $6::time, off_calendar = $7 where id = $2 and user_id = $1", [me, id, words, w.at, w.remind, w.ends, w.hidden]));
  // Its days change. The ones before the day it was opened on stay as they were, ticks and all, so from there on it's a to-do of its own.
  const [rest] = was.days && (before || weekly) && isDate(when.on ?? "") ? await q<{ id: string }>(`with n as (insert into todos (user_id, title, day, color, days, until) select user_id, title, $3::date, color, days, until from todos where id = $2 and user_id = $1 and day < $3::date and (until is null or until >= $3::date) returning id),
    k as (update todo_ticks set todo_id = n.id from n where todo_id = $2 and todo_ticks.day >= $3::date), o as (update todos set until = $3::date - 1 from n where todos.id = $2) select id::text from n`, [me, id, when.on]) : [];
  id = rest?.id ?? id;
  const start = weekly ? (rest ? when.on! : was.from ?? today) : day || null, until = weekly && before ? was.until : w.until, days = weekly || (until ? EVERY_DAY : 0);
  // going between one day and several keeps the tick of the day it's on
  await q("insert into todo_ticks (todo_id, day) select id, coalesce(day, done_on) from todos where id = $2 and user_id = $1 and days = 0 and done_on is not null and $3::int > 0 on conflict do nothing", [me, id, days]);
  await q(`update todos t set title = $3, day = $4::date, until = $5::date, days = $9, at = $6::time, remind = $7, ends = $8::time, off_calendar = $10,
    done_on = case when $9 > 0 then null when days > 0 then (select k.day from todo_ticks k where k.todo_id = t.id and k.day = $4::date and not k.skipped) else done_on end where id = $2 and user_id = $1`, [me, id, words, start, until, w.at, w.remind, w.ends, days, w.hidden]);
  await q("delete from todo_ticks k using todos t where t.id = k.todo_id and t.id = $2 and t.user_id = $1 and t.days = 0", [me, id]);
  if (!weekly && (was.from !== day || was.until !== w.until)) await q("delete from todo_ticks k using todos t where t.id = k.todo_id and t.id = $2 and t.user_id = $1 and k.skipped", [me, id]); // new dates start whole
}
export const paintTodo = (q: Query, me: string, id: string, color: Color) => q("update todos set color = $3 where id = $2 and user_id = $1", [me, id, color]);
// A repeating one can go from one day only, or from that day on. Without a day, or if nothing would be left, it goes for good.
export async function removeTodo(q: Query, me: string, id: string, day: string | null = null, later = false) {
  if (day && !later) return q("insert into todo_ticks (todo_id, day, skipped) select id, $3::date, true from todos where id = $2 and user_id = $1 and days > 0 on conflict (todo_id, day) do update set skipped = true", [me, id, day]);
  if (day) await q("update todos set until = $3::date - 1 where id = $2 and user_id = $1 and days > 0 and day < $3::date", [me, id, day]);
  return q("delete from todos where id = $2 and user_id = $1 and ($3::date is null or day >= $3::date)", [me, id, day]);
}

const FEELS = { 1: "Easy", 2: "Okay", 3: "Hard" };
// Everything with a date from "from" to "to", in order.
export async function entriesOf(q: Query, me: string, zone: Local, today: string, from: string, to: string): Promise<Entry[]> {
  const [exams, todos, again, homework, aims, plans] = await Promise.all([examsOf(q, me, from),
    q<Todo>(`${ONCE} and day between $2::date and $3::date order by id`, [me, from, to]),
    repeatsOf(q, me, from, to),
    homeworkOf(q, me), aimsOf(q, me, me), activePlans(q, me, today)]);
  const time = (t: number) => new Intl.DateTimeFormat("en-GB", { timeZone: zoneOf(zone), hour: "2-digit", minute: "2-digit" }).format(t), topics = await Promise.all(plans.map((p) => topicsOf(q, p.id)));
  const all: Entry[] = [
    ...exams.map((e) => ({ day: e.day, kind: "exam" as const, id: e.id, title: e.subject, color: e.color, note: [e.at, FEELS[e.feel]].filter(Boolean).join(" · ") })),
    ...homework.flatMap((h) => {
      if (h.due === null) return [];
      const due = dueShown(h.due, zone), day = dayFor(zone, new Date(due)), night = typeof zone !== "string" && isLate(zone, new Date(due));
      return [{ day, kind: "homework" as const, id: h.id, title: h.title, note: `${h.course} · ${timeOf({ day, at: time(due), ends: null, night })}`, link: h.link }];
    }),
    ...byTime([...again, ...todos]).filter((t) => !t.hidden).map((t) => ({ day: t.day!, kind: "todo" as const, id: t.id, title: t.title, note: t.days || t.at ? ["To do", timeOf(t), daysOf(t)].filter(Boolean).join(" · ") : "", color: t.color, done: t.done, repeats: t.days > 0 })),
    ...aims.filter((a) => !a.done).map((a) => ({ day: a.ends_on, kind: "aim" as const, id: a.id, title: a.title, note: "Long-term goal", link: "/goals" })),
    ...plans.flatMap((plan, n) => { // only what they asked the planner to put here
      const seen = new Set<string>();
      return place(plan, today).flatMap((p) => {
        const t = topics[n][p.i], title = (plan.calendar !== "all" && plan.calendar?.find((c) => c.topic === t.topic)?.as) || named(t), key = `${p.day} ${title}`;
        if (!p.day || p.state === "done" || !onCalendar(plan, t.topic) || seen.has(key)) return [];
        seen.add(key);
        return [{ day: p.day, kind: "plan" as const, id: `${plan.id}-${p.i}`, title, note: plans.length > 1 ? `Plan: ${plan.goal}` : "From your plan", color: exams.find((e) => e.subject === t.exam)?.color, done: t.done, link: `/planner?plan=${plan.id}` }];
      });
    }),
  ];
  return all.filter((e) => e.day >= from && e.day <= to).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)); // sorting keeps the order above within a day
}

// Whole weeks, Monday first, that cover the month "day" is in.
export function monthOf(day: string) {
  const first = day.slice(0, 8) + "01", start = addDays(first, -weekday(first)), days: string[] = [];
  for (let d = start; d.slice(0, 7) <= day.slice(0, 7) || days.length % 7; d = addDays(d, 1)) days.push(d);
  return { first, days };
}
export function inDays(day: string, today: string) {
  const n = Math.round((Date.parse(day) - Date.parse(today)) / 864e5);
  return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n < 0 ? `${-n} ${n === -1 ? "day" : "days"} ago` : `In ${n} days`;
}
