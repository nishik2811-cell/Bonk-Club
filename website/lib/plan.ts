// Following a plan. It's a list of topics in order, each worth the same time, and where someone is in it is simply how long
// they've studied for it. So a missed day, half a day and an extra hour all work the same way: today asks for what's left,
// shared over the study days left, and never more than the most time they said they have.
import type { Lecture } from "./lectures.ts";
import type { Query } from "./db.ts";
import { addDays, isDate, minutesText, weekday } from "./days.ts";
import { MOST_GOALS, MOST_MINUTES } from "./goals.ts";
import type { Sees } from "./sees.ts";
import { MAIL } from "./site.ts";

export type Source = { title: string; url: string };
export type Topic = { topic: string; task: string; sources: Source[]; exam?: string | null; exam_id?: string | null; done?: boolean };
// Only what they ask for goes on the calendar. By a topic's name, since its number and day can move. "as": how they want it written.
export type OnCalendar = "all" | { topic: string; as: string }[];
export const onCalendar = (p: Pick<Plan, "calendar">, topic: string) => p.calendar === "all" || Boolean(p.calendar?.some((c) => c.topic === topic));
export type Plan = {
  id: string; goal: string; level: string; span: number; days: number; minutes: number; base: number; daily: number;
  state: "working" | "draft" | "failed" | "active"; problem: string | null; note: string | null; sources: Source[];
  goal_id: string | null; starts_on: string | null; ends_on: string | null; eased: boolean; trimming: boolean; trims: number;
  exams: boolean; due: { n: number; by: string }[]; // written around exams: how many topics have to be done by the day before each
  lectures: Lecture[];
  calendar: OnCalendar | null; // null: not asked yet
  room: Room | null; stretch: boolean; // how full their days are, and whether a free day can go over "minutes"
  count: number; before: number; now: number; // topics; minutes studied for it up to yesterday, and up to now
};
// Minutes that are taken: on each weekday, and on top of that on some dates. "classes" is the part of the week that's classes.
export type Room = { on: string; week: number[]; classes: number[]; dates: Record<string, number> };
export type PlanInput = { goal: string; level: string; span: number; days: number; minutes: number; exams?: boolean; lectures?: Lecture[]; start?: string };
export const MOST_SPAN = 366, EXAM_WEEKS = 12, MOST_TRIMS = 5, MOST_PLANS = 5;
// What one person can use of the site's shared AI and search keys in 30 days. Whoever runs the site gets more.
// The admin can change the number of plans, for everyone or for one person. Tries, which include plans that failed, are twice that.
export const PLANS = 10, OWNER_PLANS = 50;
const OWNER = `(u.runs_group or u.email = '${MAIL}')`;
export const PLAN_LIMIT = `coalesce(u.plan_limit, case when ${OWNER} then ${OWNER_PLANS} end, (select plans from site), ${PLANS})`;
export const limitsOf = async (q: Query, me: string) => { const [l] = await q<{ plans: number; owner: boolean }>(`select ${PLAN_LIMIT} as plans, ${OWNER} as owner from users u where u.id = $1`, [me]); return { plans: l.plans, tries: l.plans * 2, talk: l.owner ? 200 : 40 }; };
// Plans that failed only count as tries.
export async function plansLeft(q: Query, me: string) {
  const [most, [n]] = await Promise.all([limitsOf(q, me), q<{ made: number; tried: number }>("select count(*) filter (where problem is null)::int as made, count(*)::int as tried from plans where user_id = $1 and created_at > now() - interval '30 days'", [me])]);
  return { most: most.plans, left: Math.max(0, Math.min(most.plans - n.made, most.tries - n.tried)), why: n.made >= most.plans ? `${most.plans} new plans` : `${most.tries} tries` };
}
const SLACK = 5; // minutes that don't matter

export const plain = (s: string, most: number) => s.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, most).trim();
// The pages someone points to in what they typed, newest first if it's a chat.
const LINK = /https?:\/\/[^\s<>"“”']+/gi;
export const linksIn = (s: string) => [...new Set((s.match(LINK) ?? []).map((l) => l.replace(/[).,!?;:\]]+$/, "")).filter((l) => URL.canParse(l)))].slice(0, 3);
export const unlinked = (s: string) => s.replace(LINK, " ").replace(/\s+/g, " ").trim();
// "Start from tomorrow", said while asking for a plan. Any other day can be picked before starting it, or said in its chat.
const TOMORROW = /\b(?:start\w*|begin\w*|from)\b[^.?!\n]{0,25}?\b(day after )?(?:tom+or+[ow]\w*|tmrw?)\b/i;
export function cleanPlan(d: { goal: string; level: string; span: number; days: number[]; minutes: number }, today: string): PlanInput | string {
  const typed = plain(d.goal, 1000), links = linksIn(typed), goal = plain(unlinked(typed), 200) || (links[0] ?? "").slice(0, 200), days = d.days.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).reduce((m, n) => m | (1 << n), 0);
  if (goal.length < 3) return "Say what you want to get done.";
  if (!(Number.isInteger(d.span) && d.span >= 1 && d.span <= MOST_SPAN)) return "Pick between a day and a year.";
  if (!days) return "Pick at least one day.";
  if (!studyDays(days, today, addDays(today, d.span - 1)).length) return "None of the days you picked fall in that time.";
  if (d.minutes !== 0 && !(Number.isInteger(d.minutes) && d.minutes >= 10 && d.minutes <= MOST_MINUTES)) return "Pick a time between 10 minutes and 16 hours a day, or leave it empty."; // 0: the planner says how much it takes
  const later = TOMORROW.exec(`${typed}\n${d.level}`);
  return { goal, level: plain([d.level, ...links].join(" "), 1000), span: d.span, days, minutes: d.minutes, ...(later && { start: addDays(today, later[1] ? 2 : 1) }) };
}
export const perWeek = (mask: number) => [0, 1, 2, 3, 4, 5, 6].filter((n) => mask & (1 << n)).length;
// How a day's time is shared out: a free day gets more, a full one less. Someone has about 10 hours to use in a day, whatever is on
// it comes off that, and even the fullest day keeps a little. ponytail: a to-do is half an hour and an exam three; ask how long if that's too rough.
const USABLE = 600, LEAST = 120, EVEN = 45, EXAM = 180, TODO = "case when ends is null then 30 else (extract(epoch from ends - at)::int / 60 + 1440) % 1440 end"; // a to-do's own time, or half an hour // plans of up to EVEN minutes a day fit anywhere, so they stay the same every day
export const freeOn = (room: Room | null | undefined, days: string[], daily: number) => days.map((d) => (!room || daily <= EVEN ? USABLE : Math.max(LEAST, USABLE - room.week[weekday(d)] - (room.dates[d] ?? 0))));
const differ = (free: number[], by = 1) => free.length > 0 && Math.max(...free) > Math.min(...free) * by;
export const lopsided = (room: Room | null, days: string[]) => differ(freeOn(room, days, EVEN + 1), 1.5); // enough to give the free days more topics
const capOf = (p: { minutes: number; stretch?: boolean }) => (p.stretch ? Math.max(p.minutes, Math.min(480, Math.ceil((p.minutes * 1.75) / 5) * 5)) : p.minutes);
// Minutes for each free minute, so that they add up to "total" with no day over "cap". What's over goes to the other days.
function rate(total: number, free: number[], cap: number) {
  for (let open = free, left = total; ; ) {
    const k = left / open.reduce((n, x) => n + x, 0), rest = open.filter((x) => k * x <= cap);
    if (rest.length === open.length || !rest.length) return k;
    left -= cap * (open.length - rest.length); open = rest;
  }
}
// What takes up their days. Classroom's homework isn't in it: that's only ever used to show what's due.
export async function roomOf(q: Query, me: string, today: string, from = today, but: string | null = null): Promise<Room> {
  const [[t], goals, again, dates] = await Promise.all([
    q<{ classes: { day: number; from: number; to: number; kind: string }[] }>("select classes from timetables where user_id = $1", [me]),
    // Another plan's time changes from day to day, so it counts with its usual time.
    q<{ days: number; minutes: number; ends_on: string | null }>(`select distinct on (coalesce(g.line, g.id)) g.days, coalesce(p.daily_minutes, p.base_minutes, g.target_minutes) as minutes, g.ends_on::text from goals g left join plans p on p.goal_id = coalesce(g.line, g.id) and p.state = 'active'
      where g.user_id = $1 and (g.ends_on is null or g.ends_on > $2::date) and g.target_minutes is not null and coalesce(g.line, g.id) is distinct from $3::bigint order by coalesce(g.line, g.id), g.starts_on desc`, [me, today, but]),
    q<{ days: number; minutes: number }>(`select days, ${TODO} as minutes from todos where user_id = $1 and days > 0 and (until is null or (until >= $2::date and days < 127))`, [me, today]),
    q<{ day: string; minutes: number }>(`select day::text, sum(m)::int as minutes from (select day, ${TODO} as m from todos where user_id = $1 and days = 0 union all select d::date, ${TODO} from todos, generate_series(day::timestamp, until::timestamp, '1 day') d where user_id = $1 and days = 127 union all select day, ${EXAM} from exams where user_id = $1) x where day between $2::date and $3::date group by day`, [me, from, addDays(today, MOST_SPAN)])]);
  const room: Room = { on: today, week: Array(7).fill(0), classes: Array(7).fill(0), dates: Object.fromEntries(dates.map((d) => [d.day, d.minutes])) };
  const ends = Array(7).fill(0); // classes at the same time count once
  for (const c of [...(t?.classes ?? [])].filter((c) => c.kind !== "break").sort((a, b) => a.from - b.from)) { room.classes[c.day] += Math.max(0, c.to - Math.max(c.from, ends[c.day])); ends[c.day] = Math.max(ends[c.day], c.to); }
  for (const g of goals) if (g.ends_on) for (let d = from; d <= g.ends_on; d = addDays(d, 1)) { if (isDay(g.days, d)) room.dates[d] = (room.dates[d] ?? 0) + g.minutes; }
  room.week = room.classes.map((m, i) => m + [...goals.filter((g) => !g.ends_on), ...again].reduce((n, g) => n + (g.days & (1 << i) ? g.minutes : 0), 0));
  return room;
}
export const baseFor = (most: number) => Math.max(5, Math.floor((most * 0.8) / 5) * 5); // the rest is room for catching up
// How long each topic is, and how much a normal day asks for. Usually a day is one topic. With 3 days or less, or a week of long days, it's cut into sittings of about 45 minutes. So it is when some days are much freer, or a full day would get none.
export function sizes(most: number, near: number, studyDays: number, lopsided = false) {
  const day = baseFor(most), some = !lopsided && (near > 7 || (near > 3 && day <= 120)) ? 1 : Math.max(1, Math.min(Math.round(day / 50), Math.floor(60 / Math.max(1, studyDays)))), base = Math.max(5, Math.floor(day / some / 5) * 5);
  return { base, daily: base * some };
}
// Each day as many times as it has topics. Less than one a day leaves days out evenly.
export function sittings(days: string[], each: number[]) { let sum = 0; return days.flatMap((d, i) => { const was = Math.floor(sum + 1e-6); sum += each[i]; return Array<string>(Math.floor(sum + 1e-6) - was).fill(d); }); }
type Spread = Pick<Plan, "days" | "base" | "daily" | "minutes"> & Partial<Pick<Plan, "room" | "stretch" | "starts_on" | "ends_on">>;
// The time each of these days is meant to have. "daily" is what they have on average over the whole plan.
function meant(p: Spread, on: string[]) {
  const free = freeOn(p.room, on, p.daily), all = p.starts_on && p.ends_on ? freeOn(p.room, studyDays(p.days, p.starts_on, p.ends_on), p.daily) : free, usual = all.reduce((n, x) => n + x, 0) / all.length;
  return free.map((x) => (p.daily * x) / usual);
}
// Each day as many times as it has topics.
export function spread(p: Spread, on: string[]) {
  const free = freeOn(p.room, on, p.daily), sum = meant(p, on).reduce((n, x) => n + x, 0) / p.base, k = rate(sum * p.base, free, capOf(p));
  const whole = differ(free) ? Math.floor(sum + 0.2) / sum : 1; // nearly a whole topic is one: there's room for that much
  return sittings(on, free.map((x) => (Math.min(capOf(p), k * x) / p.base) * whole));
}
export const spanText = (n: number) => (n % 7 ? `${n} ${n === 1 ? "day" : "days"}` : `${n / 7} ${n === 7 ? "week" : "weeks"}`);

const isDay = (mask: number, day: string) => (mask & (1 << weekday(day))) > 0;
function studyDays(mask: number, from: string, to: string) {
  const all: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isDay(mask, d)) all.push(d);
  return all;
}

// The first day it can still use: today, or the day it starts if that's to come.
export const begins = (p: Partial<Pick<Plan, "starts_on">>, today: string) => (p.starts_on && p.starts_on > today ? p.starts_on : today);
type Pace = Spread & Pick<Plan, "count" | "before" | "ends_on"> & { due?: Plan["due"] };
const five = (m: number) => Math.max(5, Math.ceil(m / 5 - 1e-9) * 5);
// Only looks at the days before today, so nothing done today can make today shorter, and filling in yesterday late still counts.
export function pace(p: Pace, today: string) {
  const left = Math.max(0, p.count * p.base - p.before), days = p.ends_on ? studyDays(p.days, begins(p, today), p.ends_on) : [];
  // Each exam is its own finish line, and the one that asks for the most a day decides.
  const lines = [{ left, room: days.length }, ...(p.due ?? []).filter((x) => x.by >= today).map((x) => ({ left: Math.max(0, x.n * p.base - p.before), room: days.filter((d) => d <= x.by).length }))].filter((x) => x.left > SLACK);
  const done = left <= SLACK, need = Math.max(0, ...lines.map((x) => (x.room ? five((x.left - SLACK) / x.room) : Infinity)));
  const free = freeOn(p.room, days, p.daily), uneven = differ(free), most = uneven ? capOf(p) : p.minutes, usual = meant(p, days), sum = (n: number) => usual.slice(0, n).reduce((a, x) => a + x, 0);
  const k = days.length ? Math.max(0, ...lines.map((x) => (x.room ? rate(Math.min(x.left - SLACK, x.room * p.minutes), free.slice(0, x.room), most) : rate(days.length * p.minutes, free, most)))) : 0;
  const loads = done ? days.map(() => 0) : free.map((x) => Math.min(most, five(k * x))), target = loads[0] ?? Math.min(need, p.minutes); // minutes for each day left, and for today or the next one
  return { left, days, need, done, loads, target, uneven, most, each: uneven && !done ? five(loads.reduce((n, x) => n + x, 0) / loads.length) : target, fits: lines.every((x) => x.left <= x.room * p.minutes + SLACK), behind: Math.max(left - sum(days.length), ...lines.map((x) => x.left - sum(x.room))) };
}
export function paceText(p: Pace, today: string) {
  const { target, behind, fits, done, days, uneven } = pace(p, today);
  if (uneven) return done || !fits || Math.abs(behind) < 20 ? "" : `You're ${minutesText(Math.round(Math.abs(behind) / 5) * 5)} ${behind > 0 ? "behind, so the days left are a little longer." : "ahead, so the days left are a little shorter."}`;
  if (done || !fits || !days.length || target === p.daily || Math.abs(behind) <= SLACK) return "";
  return behind > 0 ? `You're ${minutesText(behind)} behind, so each day is now ${minutesText(target)} instead of ${minutesText(p.daily)}.`
    : `You're ${minutesText(-behind)} ahead, so each day is now only ${minutesText(target)}.`;
}
// What would make it fit again: more time a day, or the first date that gives enough days.
export function ways(p: Pace, today: string) {
  const { left, days, need } = pace(p, today);
  let ends = p.ends_on! < today ? today : p.ends_on!;
  if (!p.due?.length) for (let i = 0; i < 400 && !pace({ ...p, ends_on: ends }, today).fits; i++) ends = addDays(ends, 1);
  const room = days.length * p.minutes, kept = Math.ceil(p.before / p.base);
  return { minutes: need <= MOST_MINUTES ? need : null, ends_on: left && !p.due?.length && pace({ ...p, ends_on: ends }, today).fits ? ends : null,
    kept, topics: Math.floor((p.before + room - kept * p.base) / p.base) };
}
// Which day each topic falls on, going at today's pace.
// A plan that hasn't been started, as if it was, from the day they want or today.
export const asIf = (p: Plan, today: string): Plan => (p.ends_on ? p : { ...p, ends_on: p.due.length ? p.due.at(-1)!.by : addDays(begins(p, today), p.span - 1) });
export type Placed = { i: number; state: "done" | "today" | "later" | "nofit"; day: string | null };
export function place(p: Pace & Pick<Plan, "now">, today: string): Placed[] {
  const { days, target, loads, uneven } = pace(p, today), on = days[0] === today;
  // With days of different lengths a topic goes on the one that has most of it.
  const at = (from: number) => { let sum = 0; const m = from - p.before + (uneven ? p.base / 2 : SLACK), i = loads.findIndex((x) => m < (sum += x)); return i < 0 ? null : days[i]; };
  return Array.from({ length: p.count }, (_, i) => {
    const from = i * p.base, to = from + p.base, shared = Math.min(to, p.before + target) - Math.max(from, p.before);
    const day = target ? at(from) : null;
    if (on && shared >= Math.min(p.base, 10)) return { i, state: "today", day: today };
    if (to <= p.now + SLACK) return { i, state: "done", day: to > p.before + SLACK ? day : null }; // done early today: it stays on its day until tomorrow, so it can be unticked
    return { i, state: day ? "later" : "nofit", day: day === today && on ? days[1] ?? null : day };
  });
}
// One topic, or a whole day's at once. With all of today's done the plan's goal is done for today too, whatever the timer says.
export async function tickTopic(q: Query, me: string, today: string, plan: string, n: number | number[], done: boolean) {
  await q("update plan_days d set done_on = case when $4 then $5::date end from plans p where p.id = d.plan_id and p.user_id = $1 and p.state = 'active' and p.id = $2 and d.n = any($3::int[]) and (d.done_on is not null) <> $4", [me, plan, [n].flat(), done, today]);
  const p = await activePlan(q, me, today, plan);
  if (!p) return;
  const topics = await topicsOf(q, plan), on = place(p, today).filter((x) => x.state === "today"), goal = "from goals g where coalesce(g.line, g.id) = $1 and g.starts_on <= $2::date and (g.ends_on is null or g.ends_on >= $2::date)";
  await q(on.length && on.every(({ i }) => topics[i].done || timed(p, i)) ? `insert into checkins (goal_id, day) select g.id, $2::date ${goal} on conflict do nothing` : `delete from checkins where day = $2::date and goal_id in (select g.id ${goal})`, [p.goal_id, today]);
}
// Finished by the time studied alone, without a tick.
export const timed = (p: Pick<Plan, "now" | "base">, i: number) => (i + 1) * p.base <= p.now + 2;
// The ones after it move up a place. The last one stays: without topics there's no plan.
export async function dropTopic(q: Query, me: string, today: string, plan: string, n: number) {
  const p = await activePlan(q, me, today, plan);
  if (!p || p.trimming || p.count < 2 || n < 1 || n > p.count) return false;
  await q("with gone as (delete from plan_days where plan_id = $1 and n = $3) update plan_days d set topic = s.topic, task = s.task, sources = s.sources, exam_id = s.exam_id, done_on = s.done_on from plan_days s where d.plan_id = $1 and s.plan_id = $1 and s.n = d.n + 1 and d.n >= $2", [p.id, n, p.count]);
  const now = await activePlan(q, me, today, p.id);
  if (now) await settleOne(q, me, today, now);
  return true;
}
export const nowOn = (p: Pick<Plan, "now" | "base" | "count">) => Math.min(p.count - 1, Math.floor((p.now + SLACK) / p.base));

const SELECT = `select p.id::text, p.goal, p.level, coalesce(p.span, p.weeks * 7) as span, p.days, p.minutes, p.base_minutes as base, coalesce(p.daily_minutes, p.base_minutes) as daily, p.note, p.sources, p.lectures, p.calendar, p.goal_id::text, p.starts_on::text, p.ends_on::text, p.trims, p.exams, p.room, coalesce(p.stretch, p.note like 'I''d give this about%', false) as stretch, -- older plans have it in their note
    (select coalesce(json_agg(json_build_object('n', x.n, 'by', x.by) order by x.by), '[]') from (select max(d.n) as n, (e.day - 1)::text as by from plan_days d join exams e on e.id = d.exam_id where d.plan_id = p.id group by e.day) x) as due,
    case when p.state = 'working' and p.created_at < now() - interval '6 minutes' then 'failed' else p.state end as state,
    case when p.state = 'working' and p.created_at < now() - interval '6 minutes' then 'It took too long. Try again.' else p.problem end as problem,
    coalesce(p.eased_on = $2::date, false) as eased, coalesce(p.trimming_at > now() - interval '6 minutes', false) as trimming,
    (select count(*) from plan_days d where d.plan_id = p.id)::int as count, greatest(t.before, p.base_minutes * k.before)::int as before, greatest(t.now, p.base_minutes * k.now)::int as now
  from plans p, lateral (select coalesce(min(n) filter (where done_on is null), max(n) + 1, 1) - 1 as now, coalesce(min(n) filter (where done_on is null or done_on >= $2::date), max(n) + 1, 1) - 1 as before from plan_days where plan_id = p.id) k, -- topics ticked off from the start count like the time they'd take
    lateral (select coalesce(sum(s.seconds) filter (where s.day < $2::date), 0) / 60 as before, coalesce(sum(s.seconds), 0) / 60 as now
    from goals g join studied s on s.goal_id = g.id where coalesce(g.line, g.id) = p.goal_id and s.day >= p.starts_on) t`;
export const activePlans = (q: Query, me: string, today: string) => q<Plan>(`${SELECT} where p.user_id = $1 and p.state = 'active' order by p.ends_on, p.id`, [me, today]);
export const activePlan = async (q: Query, me: string, today: string, id?: string): Promise<Plan | undefined> => (await activePlans(q, me, today)).find((p) => !id || p.id === id);
export const newPlan = async (q: Query, me: string, today: string): Promise<Plan | undefined> => (await q<Plan>(`${SELECT} where p.user_id = $1 and p.state in ('working', 'draft', 'failed')`, [me, today]))[0];
export const topicsOf = (q: Query, plan: string) => q<Topic>("select d.topic, d.task, d.sources, e.subject as exam, d.exam_id::text, d.done_on is not null as done from plan_days d left join exams e on e.id = d.exam_id where d.plan_id = $1 order by d.n", [plan]);

// Which exam to study for on each day. It fills the days from the last one back: only an exam that's still to come can have a
// day, and the one furthest behind its share gets it. So the day before an exam is that subject's, and hard ones get more.
export type Slot = { id: string; day: string; share: number; most?: number };
export function arrange(exams: Slot[], days: string[]): string[] {
  const got = new Map(exams.map((e) => [e.id, 0])), out: string[] = [];
  for (const d of [...days].reverse()) {
    const [next] = exams.filter((e) => e.day > d && got.get(e.id)! < (e.most ?? Infinity)).sort((a, b) => got.get(a.id)! / a.share - got.get(b.id)! / b.share || b.share - a.share);
    if (next) { got.set(next.id, got.get(next.id)! + 1); out.unshift(next.id); }
  }
  return out;
}
export const examDays = (mask: number, from: string, last: string) => studyDays(mask, from, addDays(last, -1));
export const reached = (p: Pick<Plan, "now" | "base" | "count">) => Math.max(0, Math.min(p.count, Math.ceil((p.now - SLACK) / p.base))); // topics done or begun

// After an exam moves, is removed or is over, what's left of the plan is put in a new order. The topics stay as they were written.
export async function rearrange(q: Query, me: string, today: string) { for (const p of await activePlans(q, me, today)) if (p.exams) await reorder(q, me, today, p); }
async function reorder(q: Query, me: string, today: string, p: Plan) {
  const kept = reached(p), all = await q<Topic & { exam_id: string | null; day: string | null }>("select d.topic, d.task, d.sources, d.exam_id::text, e.day::text from plan_days d left join exams e on e.id = d.exam_id where d.plan_id = $1 order by d.n", [p.id]);
  const rest = all.slice(kept).filter((t) => t.day && t.day > today), exams = [...new Map(rest.map((t) => [t.exam_id!, { id: t.exam_id!, day: t.day! }])).values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  const left = new Map(exams.map((e) => [e.id, rest.filter((t) => t.exam_id === e.id)])), last = exams.at(-1)?.day;
  const order = last ? arrange(exams.map((e) => ({ ...e, share: left.get(e.id)!.length, most: left.get(e.id)!.length })), spread({ ...p, daily: Math.max(p.base, p.daily), ends_on: addDays(last, -1) }, examDays(p.days, begins(p, today), last))) : [];
  // More topics than days: the extra ones go in once every earlier exam is over, so they only squeeze their own, and the pace makes room.
  for (const e of exams) order.splice(1 + Math.max(-1, ...exams.filter((x) => x.day < e.day).map((x) => order.lastIndexOf(x.id))), 0, ...(Array(left.get(e.id)!.length - order.filter((id) => id === e.id).length).fill(e.id) as string[]));
  const days = order.map((id, i) => { const { topic, task, sources } = left.get(id)!.shift()!; return { n: kept + i + 1, topic, task, sources, exam_id: id }; });
  await saveDays(q, p.id, kept, days, last ? addDays(last, -1) : addDays(today, -1));
  const now = await activePlan(q, me, today, p.id);
  if (now) await settleOne(q, me, today, now);
}
type Day = Omit<Topic, "exam"> & { n: number };
// Replaces everything after the first "kept" topics. One that keeps its name keeps its tick.
export const saveDays = (q: Query, plan: string, kept: number, days: Day[], ends_on: string | null) => q(
  `with p as (update plans set ends_on = coalesce($4::date, ends_on) where id = $1), gone as (delete from plan_days where plan_id = $1 and n > $3::int + json_array_length($2::text::json))
   insert into plan_days (plan_id, n, topic, task, sources, exam_id, done_on) select $1::bigint, d.*, (select max(o.done_on) from plan_days o where o.plan_id = $1 and lower(o.topic) = lower(d.topic) having count(*) = 1) from json_to_recordset($2::text::json) as d(n int, topic text, task text, sources jsonb, exam_id bigint)
   on conflict (plan_id, n) do update set topic = excluded.topic, task = excluded.task, sources = excluded.sources, exam_id = excluded.exam_id, done_on = excluded.done_on`, [plan, JSON.stringify(days), kept, ends_on]);

// Brings each plan's goal in line with where they are. It works from totals, so running it again changes nothing.
export async function settle(q: Query, me: string, today: string) { for (const p of await activePlans(q, me, today)) await settleOne(q, me, today, p); }
async function settleOne(q: Query, me: string, today: string, p: Plan): Promise<void> {
  // Looked up once a day, so what they add today can't make today easier.
  if (p.room?.on !== today) { p.room = await roomOf(q, me, today, p.starts_on!, p.goal_id); await q("update plans set room = $2::text::jsonb where id = $1", [p.id, JSON.stringify(p.room)]); }
  // An exam that's over takes the topics nobody got to with it. That puts the rest in order and comes back here.
  if (p.exams && p.ends_on! >= today && p.due.some((x) => x.by < today && x.n > reached(p))) return reorder(q, me, today, p);
  const { target, done } = pace(p, today);
  if (done || (p.exams && p.ends_on! < today)) { // after the last exam there's nothing left to choose
    await q("with e as (update plans set state = 'ended', note = 'finished' where id = $1) update goals set ends_on = $3::date - 1 where coalesce(line, id) = $2 and ends_on >= $3::date", [p.id, p.goal_id, today]);
    return;
  }
  if (p.ends_on! < today) return; // out of days: it waits for them to choose
  const [g] = await q<{ id: string; target: number; days: number; ends_on: string; starts_on: string }>("select id::text, target_minutes as target, days, ends_on::text, starts_on::text from goals where coalesce(line, id) = $1 order by starts_on desc limit 1", [p.goal_id]);
  if (!g) return;
  const minutes = p.eased && g.ends_on >= today ? Math.max(g.target, target) : target;
  const same = g.target === minutes && g.days === p.days;
  if (same && g.ends_on === p.ends_on) return;
  if (g.starts_on >= today || (same && g.ends_on >= today)) await q("update goals set target_minutes = $2, ends_on = $3::date, days = $4 where id = $1", [g.id, minutes, p.ends_on, p.days]);
  else {
    // Past days keep the time they had. Anything already studied today moves along with the goal.
    const [next] = await q<{ id: string }>(
      `with old as (update goals set ends_on = least(ends_on, $2::date - 1) where id = $1 returning *)
       insert into goals (user_id, line, title, days, target_minutes, sees, starts_on, ends_on) select user_id, $3, title, $6, $4, sees, $2::date, $5::date from old
       on conflict (line, starts_on) where line is not null do update set target_minutes = excluded.target_minutes, ends_on = excluded.ends_on, days = excluded.days returning id::text`, [g.id, today, p.goal_id, minutes, p.ends_on, p.days]);
    await q("update sessions set goal_id = $2 where goal_id = $1 and day >= $3::date", [g.id, next.id, today]);
  }
}

// Moves its first day. Once it's going, that only works while nothing was done before the new one: then those days were never part of it.
export async function startOn(q: Query, me: string, today: string, p: Plan, day: string) {
  if (!isDate(day) || day < today || day > addDays(today, MOST_SPAN) || (p.due.length && !studyDays(p.days, day, p.due.at(-1)!.by).length)) return false;
  if (p.state !== "active") return (await q("update plans set starts_on = $3::date where id = $2 and user_id = $1 and state = 'draft' returning id", [me, p.id, day])).length > 0;
  const line = "goal_id in (select id from goals where coalesce(line, id) = $2)";
  if ((await q(`select 1 from plan_days where plan_id = $1 and done_on < $3::date union all select 1 from checkins where ${line} and day < $3::date union all select 1 from sessions where ${line} and day < $3::date`, [p.id, p.goal_id, day])).length) return false;
  await q("with v as (select id, id = first_value(id) over (order by starts_on desc) as newest from goals where coalesce(line, id) = $1) update goals g set starts_on = case when newest then $2::date else starts_on end, ends_on = case when newest then ends_on else starts_on - 1 end from v where v.id = g.id", [p.goal_id, day]);
  await q("update plans set ends_on = case when exams then ends_on else $2::date + (ends_on - starts_on) end, starts_on = $2::date, room = null where id = $1", [p.id, day]);
  await (p.exams ? rearrange(q, me, today) : settle(q, me, today));
  return true;
}
// One tap turns the draft into a goal with a study time, starting today or on the day they picked.
export async function usePlan(q: Query, me: string, today: string, sees: Sees) {
  const made = await q(
    `with p as (select * from plans where user_id = $1 and state = 'draft' and (trimming_at is null or trimming_at < now() - interval '6 minutes') and (select count(*) from plans a where a.user_id = $1 and a.state = 'active') < $5
         and (select count(*) from goals g where g.user_id = $1 and g.starts_on <= $2::date and (g.ends_on is null or g.ends_on >= $2::date)) < $4),
       g as (insert into goals (user_id, title, days, target_minutes, starts_on, ends_on, sees) select user_id, left(goal, 60), days, coalesce(daily_minutes, base_minutes), greatest(starts_on, $2::date), greatest(starts_on, $2::date) + coalesce(span, weeks * 7) - 1, $3 from p returning id, starts_on, ends_on)
     update plans set state = 'active', goal_id = g.id, starts_on = g.starts_on, ends_on = g.ends_on from g where plans.id = (select id from p) and plans.state = 'draft' returning plans.id`, [me, today, sees, MOST_GOALS, MOST_PLANS]);
  if (made.length) await rearrange(q, me, today); // exam dates may have changed since it was written
  return made.length > 0;
}
export const dropDraft = (q: Query, me: string) => q("update plans set state = 'ended' where user_id = $1 and state in ('draft', 'failed')", [me]);
// Today still counts, like removing any other goal.
export const stopPlan = (q: Query, me: string, today: string, id: string) =>
  q("with p as (update plans set state = 'ended' where user_id = $1 and id = $3 and state = 'active' returning goal_id) update goals set ends_on = $2::date from p where coalesce(goals.line, goals.id) = p.goal_id and goals.ends_on > $2::date", [me, today, id]);

export async function giveRoom(q: Query, me: string, today: string, how: "time" | "date", id?: string) {
  const p = await activePlan(q, me, today, id);
  if (!p || pace(p, today).fits) return false;
  const w = ways(p, today), to = how === "time" ? w.minutes : w.ends_on;
  if (!to) return false;
  if (how === "time") await q("update plans set minutes = $2, eased_on = $3::date where id = $1", [p.id, to, today]);
  else await q("update plans set ends_on = $2::date, eased_on = $3::date where id = $1", [p.id, to, today]);
  await settle(q, me, today);
  return true;
}
