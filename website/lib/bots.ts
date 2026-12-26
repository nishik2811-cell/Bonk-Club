// Study bots, so there's always someone around. They're ordinary rows in users with bot_at set: how far their days have been played.
// Nothing runs while nobody's here: the next visit fills in what they've done since. The same day always comes out the same.
import { ADMIN } from "./admin.ts";
import type { Query } from "./db.ts";
import { addDays, dayFor, weekday } from "./days.ts";
import { hit, lastWhy, HITS, type Hit } from "./friends.ts";
import { makeGroup } from "./groups.ts";
import { botName } from "./named.ts";
import { award, facts, share } from "./profile.ts";

const ZONE = "Asia/Kolkata", HISTORY = 14;
// When they sit down, and how much they do: the fewest and most rounds a day, how often they skip one, and their goal in minutes.
export const WHEN = { "06:05": "Early morning", "10:35": "Late morning", "14:05": "Afternoon", "17:35": "Evening", "20:35": "Night" } as const;
export const MUCH = { little: { says: "A little", least: 1, most: 4, off: 0.25, target: 50 }, some: { says: "Quite a bit", least: 2, most: 5, off: 0.1, target: 60 }, lots: { says: "A lot", least: 3, most: 6, off: 0.05, target: 75 } } as const;
type When = keyof typeof WHEN;
type Ways = { seed: number; goal: string; much: keyof typeof MUCH; blocks: When[]; lengths: number[]; subjects: string[]; says: string[]; hits: boolean; // seed: what makes their days different from each other's
  habit: { title: string; days: number; at: string; keeps: number } }; // keeps: how often they really do it
export type Bot = Ways & { name: string; username: string };
// The first three. After that they live in the database, where the admin can change them.
export const BOTS: Bot[] = [
  { seed: 0, name: "Riya", username: "riya_bot", goal: "Study", much: "lots", blocks: ["06:05", "14:05"], lengths: [25, 25, 30, 45], subjects: ["Biology", "Organic chemistry", "Physics", "Biology", "Mock test"], hits: false,
    says: ["up before the sun", "one more chapter", "done, going for a walk", "ok that was a lot", "biology is mostly memorising names"], habit: { title: "Morning walk", days: 127, at: "07:50", keeps: 0.92 } },
  { seed: 1, name: "Ishaan", username: "ishaan_bot", goal: "Coding", much: "some", blocks: ["10:35", "17:35"], lengths: [25, 30, 45, 45], subjects: ["Algorithms", "Web project", "Maths", "Web project"], hits: true,
    says: ["it finally compiled", "bugs: 0, me: 1", "your turn", "deleted more than I wrote", "legs day AND coding"], habit: { title: "Gym", days: 0b0010101, at: "19:15", keeps: 0.8 } },
  { seed: 2, name: "Myra", username: "myra_bot", goal: "Exam prep", much: "little", blocks: ["20:35"], lengths: [25], subjects: ["History", "Economics", "English"], hits: false, // the one who slacks off
    says: ["did it at the last minute", "night owl things", "I said I'd do it and I did", "coffee helped"], habit: { title: "Read 10 pages", days: 127, at: "23:20", keeps: 0.6 } },
];
const NEW = { lengths: [25, 25, 30, 45], says: ["done for today", "that went well", "slowly but surely", "one step closer"], habit: { title: "Go for a walk", days: 127, at: "18:40", keeps: 0.75 } };
const wave = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1;
const luck = (b: Bot, day: string, what: number) => wave((Date.parse(day) / 864e5 % 5000) * 7.13 + b.seed * 101 + what * 0.37);
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
// Nobody starts on the dot, takes the same break every time, or studies every single day.
export function roundsOf(b: Bot, day: string) {
  const much = MUCH[b.much], start = (block: string) => { const [h, m] = block.split(":").map(Number); return h * 60 + m; };
  if (luck(b, day, 1) < much.off) return [];
  const count = much.least + Math.floor(luck(b, day, 2) * (much.most - much.least + 1)), all = [];
  for (const [i, block] of b.blocks.entries()) {
    const until = i + 1 < b.blocks.length ? start(b.blocks[i + 1]) : 1430, n = Math.floor((count + b.blocks.length - 1 - i) / b.blocks.length), subject = b.subjects[Math.floor(luck(b, day, 3 + i) * b.subjects.length)];
    for (let r = 0, at = start(block) + Math.floor(luck(b, day, 5 + i) * 35); r < n; r++) {
      const minutes = b.lengths[Math.floor(luck(b, day, 10 + i * 10 + r) * b.lengths.length)];
      if (at + minutes > until) break;
      all.push({ username: b.username, day, at: clock(at), round: r % 4 + 1, minutes, subject });
      at += minutes + 5 + Math.floor(luck(b, day, 40 + i * 10 + r) * 10);
    }
  }
  return all;
}

export type BotHit = { to: string; name: string; kind: Hit; why: string };
type Row = Bot & { id: string };
const load = async (q: Query) => { const [x] = await q<{ made: boolean; bots: { id: string; name: string; username: string; bot: Ways }[] | null }>(
  "select coalesce((select bots from site), false) as made, (select json_agg(json_build_object('id', id::text, 'name', name, 'username', username, 'bot', bot) order by id) from users where bot_at is not null and bot is not null and banned_at is null) as bots");
  return { made: x.made, bots: (x.bots ?? []).map(({ bot, ...who }): Row => ({ ...bot, ...who })) }; };
// The email isn't one anybody can type, so nobody can sign in as them or send them mail. They come with two weeks behind them.
const make = (q: Query, bots: Bot[], now: Date, when = "true", me?: string) => q<{ id: string }>(`with made as (insert into users (name, email, username, time_zone, email_verified_at, created_at, bot_at, bot)
       select b.name, 'bot:' || b.username, b.username, $2, now(), $3::timestamptz, $3::timestamptz, b.bot from jsonb_to_recordset($1::text::jsonb) as b(name text, username text, bot jsonb)
       where not exists (select 1 from users u where u.username = b.username) and ${when} on conflict do nothing returning id, bot)
     insert into goals (user_id, title, days, target_minutes, starts_on) select made.id, g.title, g.days, g.target, $4::date from made cross join lateral (values (made.bot->>'goal', 127, (made.bot->>'target')::int), (made.bot->'habit'->>'title', (made.bot->'habit'->>'days')::int, null)) as g(title, days, target) returning user_id::text as id`,
    [JSON.stringify(bots.map(({ name, username, ...ways }) => ({ name, username, bot: { ...ways, target: MUCH[ways.much].target } }))), ZONE, new Date(now.getTime() - HISTORY * 864e5).toISOString(), addDays(dayFor(ZONE, now), 1 - HISTORY), ...(me ? [me] : [])]);
// Gives back who got hit, so they can be told.
export async function wakeBots(q: Query, now = new Date()): Promise<BotHit[]> {
  let { made, bots } = await load(q);
  if (!made) { // once, ever
    await make(q, BOTS, now);
    await q("update users u set bot = b.bot from jsonb_to_recordset($1::text::jsonb) as b(username text, bot jsonb) where u.username = b.username and u.bot_at is not null and u.bot is null", [JSON.stringify(BOTS.map(({ name, username, ...bot }) => ({ username, bot })))]);
    await q("insert into site (bots) values (true) on conflict (one) do update set bots = true");
    bots = (await load(q)).bots;
  }
  if (!bots.length) return [];
  const today = dayFor(ZONE, now), first = addDays(today, 1 - HISTORY), days = Array.from({ length: HISTORY }, (_, i) => addDays(first, i));
  // They answer a little after you ask, like anyone would.
  await Promise.all([q("update friendships f set accepted_at = now() from users u where u.id = f.to_id and u.bot_at is not null and u.banned_at is null and f.accepted_at is null and f.declined_at is null and not f.taken_back and f.created_at < now() - interval '1 minute'"),
    q("update group_members m set joined_at = now() from users u where u.id = m.user_id and u.bot_at is not null and u.banned_at is null and m.joined_at is null and exists (select 1 from group_members o where o.group_id = m.group_id and o.joined_at is not null)"),
    q(`insert into checkins (goal_id, day) select g.id, h.day from jsonb_to_recordset($1::text::jsonb) as h(username text, title text, day date, at time) join users u on u.username = h.username and u.bot_at is not null
       join goals g on g.user_id = u.id and g.title = h.title and g.target_minutes is null where (h.day + h.at) at time zone '${ZONE}' <= $2::timestamptz and (h.day + h.at) at time zone '${ZONE}' > u.bot_at and h.day >= g.starts_on on conflict do nothing`,
      [JSON.stringify(days.flatMap((day) => bots.filter((b) => b.habit.days & (1 << weekday(day)) && luck(b, day, 7) < b.habit.keeps).map((b) => ({ username: b.username, title: b.habit.title, day, at: b.habit.at })))), now.toISOString()])]);
  // One statement, so two visits at once can't both add the same round.
  const began = await q<{ id: string; username: string }>(
    `with old as (select id, username, bot_at from users where bot_at < $2::timestamptz for update skip locked), played as (update users u set bot_at = $2::timestamptz from old where u.id = old.id)
     insert into sessions (goal_id, user_id, day, subject, round, planned_minutes, started_at)
     select g.id, old.id, r.day, r.subject, r.round, r.minutes, x.at from old join jsonb_to_recordset($1::text::jsonb) as r(username text, day date, at time, round int, minutes int, subject text) using (username) join goals g on g.user_id = old.id and g.target_minutes is not null
       cross join lateral (select (r.day + r.at) at time zone '${ZONE}' as at) x where x.at > old.bot_at and x.at <= $2::timestamptz order by x.at returning user_id::text as id, (select username from old where old.id = user_id) as username`,
    [JSON.stringify(days.flatMap((d) => bots.flatMap((b) => roundsOf(b, d)))), now.toISOString()]);
  const landed: BotHit[] = [];
  for (const [id, name] of new Map(began.map((b) => [b.id, b.username]))) {
    const b = bots.find((x) => x.username === name)!, f = await facts(q, id, ZONE, now), n = Date.parse(today) / 864e5;
    await award(q, id, f);
    if (f.done_today && luck(b, today, 8) < 0.6 && !(await q("select 1 from stories where user_id = $1 and kind = 'day' and created_at > now() - interval '20 hours'", [id])).length)
      await share(q, id, { kind: "day", title: "Finished everything today" }, b.says[Math.floor(luck(b, today, 9) * b.says.length)]);
    // Any of them hits back. Some also start it, but only in the evening where they are, and only with people who've been here lately. hit() has the other rules, like never while they're studying.
    const slack = await q<{ id: string }>(`select u.id::text from friends f join users u on u.id = f.friend_id where f.user_id = $1 and u.bot_at is null and (exists (select 1 from pokes p where p.from_id = u.id and p.to_id = $1 and p.day = $3::date)
      or ($4::boolean and extract(hour from $2::timestamptz at time zone u.time_zone) between 17 and 21
        and exists (select 1 from goals g where g.user_id = u.id and (exists (select 1 from sessions s where s.goal_id = g.id and s.day > $3::date - 4) or exists (select 1 from checkins c where c.goal_id = g.id and c.day > $3::date - 4))))) order by u.id limit 30`, [id, now.toISOString(), today, b.hits]);
    for (const s of slack) { const kind = HITS[(n + Number(s.id)) % HITS.length]; if (!(await hit(q, id, ZONE, s.id, kind, now))) landed.push({ to: s.id, name: b.name, kind, why: await lastWhy(q, id, s.id) }); }
  }
  return landed;
}
// The ones you haven't added or asked.
export const spareBots = (q: Query, me: string) => q<{ id: string; name: string; username: string; picture: null }>(
  "select id::text, name, username, null as picture from users u where bot_at is not null and banned_at is null and not exists (select 1 from friendships f where (f.from_id = $1 and f.to_id = u.id) or (f.to_id = $1 and f.from_id = u.id)) order by name", [me]);
// In a group with one already, or there's none to make one with.
export const hasCrew = async (q: Query, me: string) => (await q(`select 1 where not exists (select 1 from users where bot_at is not null and banned_at is null)
  or exists (select 1 from group_members m join group_members o using (group_id) join users u on u.id = o.user_id where m.user_id = $1 and m.joined_at is not null and u.bot_at is not null and u.banned_at is null)`, [me])).length > 0;
// All of them as friends, and a group with you in it. Null when you're in as many groups as you can be.
export async function startCrew(q: Query, me: string) {
  await q("insert into friendships (from_id, to_id, accepted_at) select $1, id, now() from users where bot_at is not null and banned_at is null on conflict (least(from_id, to_id), greatest(from_id, to_id)) do update set accepted_at = coalesce(friendships.accepted_at, now()), declined_at = null", [me]);
  const bots = await q<{ id: string }>("select id::text from users where bot_at is not null and banned_at is null order by id"), group = await makeGroup(q, me, "Study crew", bots.map((b) => b.id));
  if (group) await q("update group_members set joined_at = now() where group_id = $1 and joined_at is null", [group]);
  return group;
}

// ---- the admin's side. Each of these checks in the database that it's really the admin asking, like the ones in admin.ts.
export const MOST_BOTS = 7; // so they all fit in one group with you
export type BotRow = Row & { resting: boolean; friends: number; groups: number; minutes: number };
export const allBots = async (q: Query) => (await q<{ id: string; name: string; username: string; bot: Ways; resting: boolean; friends: number; groups: number; minutes: number }>(
  `select u.id::text, u.name, u.username, u.bot, u.banned_at is not null as resting, (select count(*)::int from friendships f join users o on o.id = case when f.from_id = u.id then f.to_id else f.from_id end where u.id in (f.from_id, f.to_id) and f.accepted_at is not null and o.bot_at is null) as friends,
     (select count(*)::int from group_members m where m.user_id = u.id and m.joined_at is not null) as groups, (select coalesce(sum(s.seconds), 0) / 60 from studied s join goals g on g.id = s.goal_id where g.user_id = u.id and s.day > current_date - 7)::int as minutes
   from users u where u.bot_at is not null and u.bot is not null order by u.id`)).map(({ bot, ...rest }): BotRow => ({ ...bot, ...rest }));
export type BotForm = { name: string; goal: string; subjects: string; much: string; when: string[]; hits: boolean };
const line = (s: string, most: number) => s.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, most);
export function cleanBot(f: BotForm): (Pick<Bot, "name" | "username" | "goal" | "much" | "blocks" | "subjects" | "hits">) | string {
  const name = line(f.name, 40), goal = line(f.goal, 40), subjects = f.subjects.split(/[,\n]/).map((s) => line(s, 40)).filter(Boolean).slice(0, 8), username = botName(name);
  if (!/^\p{L}[\p{L}\p{M} .'-]{0,19}$/u.test(name) || !username) return "Give it a name of up to 20 letters, with at least two from A to Z.";
  if (!goal) return "Say what it works on, like Study.";
  if (!subjects.length) return "Give it at least one subject.";
  const blocks = (Object.keys(WHEN) as When[]).filter((w) => f.when.includes(w));
  if (!blocks.length) return "Pick at least one time of day.";
  return { name, username, goal, subjects, blocks, hits: f.hits, much: Object.hasOwn(MUCH, f.much) ? (f.much as Bot["much"]) : "some" };
}
// Null when it worked. What they've already done stays as it was: only what's next changes.
export async function saveBot(q: Query, me: string, id: string | null, f: BotForm, now = new Date()): Promise<string | null> {
  const b = cleanBot(f); if (typeof b === "string") return b;
  const { name, username, ...ways } = b, taken = `There's already a bot called ${name}.`;
  if ((await q("select 1 from users where username = $1 and id <> $2", [username, id ?? "0"])).length) return taken;
  if (!id) return (await make(q, [{ ...NEW, ...b, seed: 3 + Math.floor(Math.random() * 5000) }], now, `(select count(*) from users where bot_at is not null) < ${MOST_BOTS} and ${ADMIN.replaceAll("$1", "$5")}`, me)).length ? null : `${MOST_BOTS} bots is the most.`;
  await q(`with b as (update users set name = $3, username = $4, email = 'bot:' || $4, bot = bot || $5::text::jsonb where id = $2 and bot_at is not null and ${ADMIN} returning id)
    update goals g set title = $6, target_minutes = $7 from b where g.user_id = b.id and g.target_minutes is not null`, [me, id, name, username, JSON.stringify(ways), ways.goal, MUCH[ways.much].target]);
  return null;
}
// Resting: off everyone's lists, like a ban, with nothing lost. The time away stays empty when it's back.
export const restBot = (q: Query, me: string, id: string, on: boolean) => q(`update users set banned_at = case when $3 then now() end, bot_at = case when $3 then bot_at else now() end where id = $2 and bot_at is not null and (banned_at is null) = $3 and ${ADMIN}`, [me, id, on]);
export const removeBot = (q: Query, me: string, id: string) => q(`delete from users where id = $2 and bot_at is not null and ${ADMIN}`, [me, id]);
