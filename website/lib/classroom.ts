// Google Classroom: what's due and not handed in yet. It asks Google for read-only access to someone's classes and their
// own work, and what teachers posted if they allow it. It keeps only the work that's still open.
import type { Trouble } from "./named.ts";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { Query } from "./db.ts";
import { place } from "./google.ts";
import { isAssignment, nameOf } from "./lectures.ts";
import { siteUrl } from "./site.ts";
import { dayFor, isLate, zoneOf, type Local } from "./days.ts";

export type Homework = { id: string; course: string; title: string; link: string | null; due: number | null; posted: number | null };
export type LinkState = { checked: number | null; expired: boolean; problem: Trouble | null };
const SCOPES = ["https://www.googleapis.com/auth/classroom.courses.readonly", "https://www.googleapis.com/auth/classroom.coursework.me.readonly"];
// What teachers post: lectures to pick, and assignments they gave out as a plain file. Everything else works without these two.
const POSTED = { courseWorkMaterials: ["courseWorkMaterial", "https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly"], announcements: ["announcements", "https://www.googleapis.com/auth/classroom.announcements.readonly"] } as const;
const CHECK_EVERY = "30 minutes", MOST_PAGES = 5;
const redirectUri = () => `${siteUrl()}/auth/classroom/callback`;

// ---- the key Google gives us is kept encrypted, so a copy of the database alone can't open anyone's Classroom
const key = () => {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters");
  return Buffer.from(hkdfSync("sha256", s, "", "classroom", 32));
};
export function seal(text: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv), body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}
export function unseal(sealed: string) {
  const b = Buffer.from(sealed, "base64url"), d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

// ---- talking to Google
export const classroomUrl = (state: string) => `${place("https://accounts.google.com/o/oauth2/v2/auth", process.env.TEST_GOOGLE_AUTH_URL)}?` +
  new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(), response_type: "code", scope: [...SCOPES, ...Object.values(POSTED).map(([, s]) => s)].join(" "), state, access_type: "offline", prompt: "consent select_account" });
// Only the files someone picks from their Drive. No key to keep: this one stops working after an hour, and goes to their browser.
const DRIVE = "https://www.googleapis.com/auth/drive.file";
export const driveUrl = (state: string) => `${place("https://accounts.google.com/o/oauth2/v2/auth", process.env.TEST_GOOGLE_AUTH_URL)}?` +
  new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(), response_type: "code", scope: DRIVE, state, prompt: "select_account" });
export async function driveKey(code: string) {
  const t = await token({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
  return (t.scope ?? "").split(" ").includes(DRIVE) ? { value: t.access_token, until: Date.now() + ((t.expires_in ?? 3600) - 120) * 1000 } : null;
}
class Expired extends Error {}
class Refused extends Error { why: Trouble; constructor(message: string, why: Trouble) { super(message); this.why = why; } }
// Google says why in one of two places: a reason of its own, or a word with an @ in front of the message.
async function refused(r: Response) {
  const e = (await r.json().catch(() => null))?.error, said = String(e?.message ?? ""), reason = String(e?.details?.find((d: any) => d?.reason)?.reason ?? /^@(\w+)/.exec(said)?.[1] ?? e?.status ?? "no reason");
  return new Refused(`Classroom answered ${r.status}: ${words(reason, 60)}`, reason === "SERVICE_DISABLED" || /has not been used in project/.test(said) ? "off" : /^Classroom(Api)?Disabled$/.test(reason) ? "blocked" : "failed");
}
const whyOf = (e: unknown): Trouble => (e instanceof Refused ? e.why : "failed");
async function token(ask: Record<string, string>) {
  const r = await fetch(place("https://oauth2.googleapis.com/token", process.env.TEST_GOOGLE_TOKEN_URL), { method: "POST", signal: AbortSignal.timeout(10e3), body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...ask }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw j?.error === "invalid_grant" ? new Expired() : new Error(`Google answered ${r.status}`);
  return j as { access_token: string; refresh_token?: string; scope?: string; expires_in?: number };
}
async function pages(path: string, ask: Record<string, string>, list: string, access: string) {
  const all: any[] = [];
  let next = "";
  for (let i = 0; i < MOST_PAGES; i++) {
    const r = await fetch(`${place("https://classroom.googleapis.com", process.env.TEST_CLASSROOM_URL)}/v1/${path}?${new URLSearchParams({ ...ask, pageSize: "100", ...(next && { pageToken: next }) })}`, { headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(15e3) });
    if (!r.ok) throw await refused(r);
    const j = await r.json();
    all.push(...(j[list] ?? []));
    if (!(next = j.nextPageToken ?? "")) break;
  }
  return all;
}
// Google gives the date and time in UTC, and leaves out an hour or minute that's zero. No time at all means 23:59.
export function dueAt(w: any): number | null {
  const d = w?.dueDate;
  if (!d?.year || !d.month || !d.day) return null;
  return w.dueTime ? Date.UTC(d.year, d.month - 1, d.day, w.dueTime.hours ?? 0, w.dueTime.minutes ?? 0) : Date.UTC(d.year, d.month - 1, d.day, 23, 59);
}
const HANDED_IN = ["TURNED_IN", "RETURNED"];
const words = (s: unknown, most: number) => String(s ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, most);

// The kinds of posts they let the site read, and the ones in a class.
const kindsIn = (scope = "") => Object.entries(POSTED).filter(([, [, s]]) => scope.split(" ").includes(s)).map(([path, [list]]) => [path, list]);
const postsIn = (course: any, kinds: string[][], access: string) => Promise.allSettled(kinds.map(([path, list]) => pages(`courses/${encodeURIComponent(course.id)}/${path}`, {}, list, access)));
const filesOf = (post: any): any[] => (post.materials ?? []).flatMap((m: any) => (m.driveFile?.driveFile?.id ? [m.driveFile.driveFile] : []));
const linkTo = (post: any): string | null => (/^https:\/\/classroom\.google\.com\//.test(post.alternateLink) ? post.alternateLink : null);
const dayOf = (post: any) => Date.parse(post.creationTime ?? post.updateTime) || 0;
// Some teachers post an assignment as material or an announcement, so Classroom itself has nothing to hand in for it.
// Going by the names: a post called "Lab 3" is one, and otherwise each file in it that is. "given": files that belong to real assignments.
function asWork(post: any, given: Set<string>) {
  const files = filesOf(post), mine = files.filter((f) => !given.has(f.id) && isAssignment(String(f.title))), whole = isAssignment(String(post.title ?? "")) && !files.some((f) => given.has(f.id));
  return whole ? [{ id: `${POST}${post.id}`, title: words(post.title, 160) }] : mine.map((f) => ({ id: `${POST}${post.id}-${f.id}`, title: words(f.title, 160).replace(KINDS, "") }));
}
const POST = "post-", KINDS = /\.[a-z]\w{0,4}$/i;
export const isPost = (w: Homework) => w.id.includes(`/${POST}`); // nothing at Google says when it's done

export async function sync(q: Query, me: string) {
  const [row] = await q<{ token: string }>("update classroom set checked_at = now() where user_id = $1 and not expired returning token", [me]);
  if (!row) return;
  try {
    const { access_token, scope } = await token({ grant_type: "refresh_token", refresh_token: unseal(row.token) }), kinds = kindsIn(scope);
    const courses = await pages("courses", { studentId: "me", courseStates: "ACTIVE" }, "courses", access_token);
    const got = await Promise.allSettled(courses.map(async (c) => {
      const at = `courses/${encodeURIComponent(c.id)}/courseWork`;
      const [work, mine, lists] = await Promise.all([pages(at, { orderBy: "dueDate desc" }, "courseWork", access_token), pages(`${at}/-/studentSubmissions`, { userId: "me" }, "studentSubmissions", access_token), postsIn(c, kinds, access_token)]);
      const done = new Set(mine.filter((s) => HANDED_IN.includes(s.state)).map((s) => s.courseWorkId));
      const given = new Set<string>(work.flatMap(filesOf).map((f) => f.id)), row = (p: any, id: string, title: string, due: number | null) => ({ course_id: String(c.id), id, course: words(c.name, 80), title: title || "Untitled", link: linkTo(p), due_at: due && new Date(due).toISOString(), posted_at: dayOf(p) ? new Date(dayOf(p)).toISOString() : null });
      const open = work.flatMap((w) => (done.has(w.id) ? [] : [row(w, String(w.id), words(w.title, 160), dueAt(w))])); // however late: it leaves when it's handed in or hidden
      const posts = lists.flatMap((l) => (l.status === "fulfilled" ? l.value : [])), posted = posts.flatMap((p) => asWork(p, given).map((x) => row(p, x.id, x.title, null)));
      return { rows: [...open, ...posted], files: [...work, ...posts].flatMap(filesOf), half: lists.some((l) => l.status === "rejected") };
    }));
    const failed = courses.filter((_, i) => got[i].status === "rejected").map((c) => String(c.id)); // these keep what was there
    if (failed.length) console.error(`[classroom] ${failed.length} of ${courses.length} classes couldn't be read`);
    const rows = got.flatMap((g) => (g.status === "fulfilled" ? g.value.rows : [])), half = courses.filter((_, i) => { const g = got[i]; return g.status === "fulfilled" && g.value.half; }).map((c) => String(c.id)); // here only the posts keep what was there
    await q("delete from homework where user_id = $1 and course_id <> all($2::text[]) and not (course_id = any($4::text[]) and id like '${POST}%') and (course_id, id) not in (select r.course_id, r.id from json_to_recordset($3::text::json) as r(course_id text, id text))", [me, failed, JSON.stringify(rows), half]);
    await q(`insert into homework (user_id, course_id, id, course, title, link, due_at, posted_at) select c.user_id, r.* from classroom c, json_to_recordset($2::text::json) as r(course_id text, id text, course text, title text, link text, due_at timestamptz, posted_at timestamptz) where c.user_id = $1
      on conflict (user_id, course_id, id) do update set course = excluded.course, title = excluded.title, link = excluded.link, due_at = excluded.due_at, posted_at = excluded.posted_at, hidden = homework.hidden and homework.due_at is not distinct from excluded.due_at`, [me, JSON.stringify(rows)]);
    await knowFiles(q, me, got.flatMap((g) => (g.status === "fulfilled" ? g.value.files : [])));
    await q("update classroom set problem = null where user_id = $1 and problem is not null", [me]);
  } catch (e) {
    if (e instanceof Expired) await q("update classroom set expired = true where user_id = $1", [me]);
    else { console.error("[classroom]", (e as Error).message); await q("update classroom set problem = $2 where user_id = $1", [me, whyOf(e)]); }
  }
}

// Lectures already in a plan learn which of these files they are, so their topics can open them: ones from their device, or from before the site kept that.
// Only by a name that no other file has.
async function knowFiles(q: Query, me: string, files: any[]) {
  const ids = new Map<string, string | null>(); for (const f of files) { const name = nameOf(String(f.title ?? "")); ids.set(name, (ids.get(name) ?? f.id) === f.id && ids.get(name) !== null ? String(f.id) : null); }
  await q(`with f as (select * from json_to_recordset($2::text::json) as r(name text, id text))
    update plans p set lectures = (select jsonb_agg(case when l ? 'file' or f.id is null then l else l || jsonb_build_object('file', f.id) end order by n) from jsonb_array_elements(p.lectures) with ordinality x(l, n) left join f on f.name = l->>'name')
    where p.user_id = $1 and exists (select 1 from jsonb_array_elements(p.lectures) l join f on f.name = l->>'name' where not l ? 'file')`, [me, JSON.stringify([...ids].flatMap(([name, id]) => (id ? [{ name, id }] : [])))]);
}
// ---- the files teachers posted or attached to an assignment, class by class, newest first. Read when someone asks to see them, and not kept.
export type PostedFile = { id: string; title: string; post: string; at: number };
export type PostedClass = { id: string; name: string; files: PostedFile[]; other: string[]; failed: boolean };
// What can't be read: pictures, films, sound, zips and what only its own program opens. Anything else is worth a try.
const CANT = /\.(jpe?g|png|gif|webp|heic|bmp|svg|mp4|mov|mkv|avi|webm|m4v|mp3|m4a|wav|zip|rar|7z|t?gz|tar|xlsx?|od[tsp]|exe|msi|apk|jar|iso|pkt|psd|db|sqlite3?|dmp|mdf|mwb|vsdx?|drawio|fig)$/i, FORM = /^https:\/\/docs\.google\.com\/(a\/[^/]+\/)?(forms|drawings)\//;
export async function posted(q: Query, me: string): Promise<PostedClass[] | "connect" | "again" | Trouble> {
  const [row] = await q<{ token: string; expired: boolean }>("select token, expired from classroom where user_id = $1", [me]);
  if (!row) return "connect";
  if (row.expired) return "again";
  try {
    const { access_token, scope } = await token({ grant_type: "refresh_token", refresh_token: unseal(row.token) });
    const kinds = kindsIn(scope);
    if (!kinds.length) return "again"; // connected before this existed, or the boxes weren't ticked
    const courses = await pages("courses", { studentId: "me", courseStates: "ACTIVE" }, "courses", access_token);
    const classes = await Promise.all(courses.map(async (c): Promise<PostedClass> => {
      const got = await postsIn(c, [...kinds, ["courseWork", "courseWork"]], access_token), files = new Map<string, PostedFile>(), other = new Map<string, string>();
      for (const p of got.flatMap((g) => (g.status === "fulfilled" ? g.value : []))) for (const f of filesOf(p)) {
        const title = words(f.title, 160), at = dayOf(p);
        if (!title) continue;
        if (CANT.test(title) || FORM.test(f.alternateLink)) other.set(f.id, title);
        else if (!(files.get(f.id)?.at! >= at)) files.set(f.id, { id: String(f.id), title, post: words(p.title ?? p.text, 90), at });
      }
      return { id: String(c.id), name: words(c.name, 80), files: [...files.values()].sort((a, b) => b.at - a.at), other: [...other.values()], failed: got.some((g) => g.status === "rejected") };
    }));
    return classes.sort((a, b) => (b.files[0]?.at ?? 0) - (a.files[0]?.at ?? 0));
  } catch (e) {
    if (e instanceof Expired) { await q("update classroom set expired = true where user_id = $1", [me]); return "again"; }
    console.error("[classroom]", (e as Error).message); return whyOf(e);
  }
}

// ---- connecting
export async function connect(q: Query, me: string, code: string): Promise<"connected" | "unticked"> {
  const t = await token({ grant_type: "authorization_code", code, redirect_uri: redirectUri() }), given = (t.scope ?? "").split(" ");
  // Google often gives back the coursework permission under its other name. It's the same one.
  const missing = SCOPES.filter((s) => !given.includes(s) && !given.includes(s.replace("coursework.me", "student-submissions.me")));
  if (!t.refresh_token || missing.length) { // Google lets people untick parts of it
    console.error("[classroom] not connected. Missing:", missing.join(" ") || "the key to keep checking", "| given:", t.scope);
    return "unticked";
  }
  await q("with old as (delete from homework where user_id = $1) insert into classroom (user_id, token) values ($1, $2) on conflict (user_id) do update set token = excluded.token, expired = false, checked_at = null, problem = null", [me, seal(t.refresh_token)]);
  await sync(q, me);
  return "connected";
}
export async function disconnect(q: Query, me: string) {
  const [gone] = await q<{ token: string }>("delete from classroom where user_id = $1 returning token", [me]);
  if (!gone) return;
  try { // our copy is gone either way; this also takes the permission back at Google
    const r = await fetch(place("https://oauth2.googleapis.com/revoke", process.env.TEST_GOOGLE_REVOKE_URL), { method: "POST", signal: AbortSignal.timeout(8e3), body: new URLSearchParams({ token: unseal(gone.token) }) });
    if (!r.ok) console.error(`[classroom] taking the permission back: Google answered ${r.status}`);
  } catch (e) { console.error("[classroom]", (e as Error).message); }
}
export const linkOf = async (q: Query, me: string): Promise<LinkState | undefined> => (await q<LinkState>("select (extract(epoch from checked_at) * 1000)::float8 as checked, expired, problem from classroom where user_id = $1", [me]))[0];
export const isStale = async (q: Query, me: string) => (await q(`select 1 from classroom where user_id = $1 and not expired and (checked_at is null or checked_at < now() - interval '${CHECK_EVERY}')`, [me])).length > 0;
export const homeworkOf = (q: Query, me: string) => q<Homework>("select course_id || '/' || id as id, course, title, link, (extract(epoch from due_at) * 1000)::float8 as due, (extract(epoch from posted_at) * 1000)::float8 as posted from homework where user_id = $1 and not hidden order by due_at, posted_at desc, title", [me]);
export const hideWork = (q: Query, me: string, id: string) => q("update homework set hidden = true where user_id = $1 and course_id || '/' || id = $2", [me, id]);
export const hideAll = (q: Query, me: string, late: boolean) => q(`update homework set hidden = true where user_id = $1 and ${late ? "due_at < now()" : "due_at is null"}`, [me]);
export const showWork = (q: Query, me: string) => q("update homework set hidden = false where user_id = $1", [me]);
export const hiddenWork = async (q: Query, me: string) => (await q<{ n: number }>("select count(*)::int as n from homework where user_id = $1 and hidden", [me]))[0].n;

// Work due at exactly midnight is shown a minute early, as 23:59, so nobody thinks they have the whole next day.
export const dueShown = (due: number, local: Local) => (new Intl.DateTimeFormat("en-GB", { timeZone: zoneOf(local), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(due) === "00:00" ? due - 60e3 : due);
// Today and tomorrow as they count them, always with the real date: 1am is still tonight, but the clock says it's the next day.
export function dueText(due: number, now: number, local: Local) {
  const zone = zoneOf(local), at = (how: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en", { timeZone: zone, day: "numeric", month: "short", ...how }).format(due);
  const day = dayFor(local, new Date(due)), days = Math.round((Date.parse(day) - Date.parse(dayFor(local, new Date(now)))) / 864e5), time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(due);
  const night = typeof local !== "string" && isLate(local, new Date(due)), when = `${at(days > 1 && days < 7 ? { weekday: "short" } : {})}, ${time}`;
  if (due < now) return days === 0 ? `Was due ${when}` : `${-days} ${days === -1 ? "day" : "days"} late · ${when}`;
  return days > 1 ? when : `${days ? (night ? "Tomorrow night" : "Tomorrow") : night ? "Tonight" : "Today"}, ${when}`;
}
