import assert from "node:assert/strict";
import { afterEach, before, beforeEach, test } from "node:test";
import { localDb, type Query } from "../lib/db.ts";
import { addDays } from "../lib/days.ts";
import * as p from "../lib/plan.ts";
import * as ai from "../lib/planner.ts";

let q: Query, n = 0, calls: { url: string; body: any }[] = [], answer: (body: any) => unknown;
const real = globalThis.fetch, D = (k: number) => addDays("2026-12-21", k), says = console.error;
before(async () => { q = await localDb(); });
const days = (k: number, sources: unknown = [1]) => ({ note: "It fits.", days: Array.from({ length: k }, (_, i) => ({ topic: `T${i + 1}`, task: "Read", sources })) });
beforeEach(() => {
  calls = []; process.env.NVIDIA_API_KEY = "nv"; process.env.TAVILY_API_KEY = "tv"; console.error = () => {};
  globalThis.fetch = (async (url: any, o: any) => {
    const body = JSON.parse(o.body); calls.push({ url: String(url), body });
    if (String(url).endsWith("/search")) return Response.json({ results: [{ title: "Syllabus", url: "https://uni.example/s", content: "Waves" }, { title: "x", url: "javascript:alert(1)" }] });
    const a = answer(body); return a instanceof Response ? a : Response.json({ choices: [{ message: { content: typeof a === "string" ? a : JSON.stringify(a) } }] });
  }) as any;
});
afterEach(() => { globalThis.fetch = real; console.error = says; });
const person = async () => String((await q("insert into users (name, email, email_verified_at) values ('T', $1, now()) returning id", [`a${++n}@example.com`]))[0].id);
const want: p.PlanInput = { goal: "Physics finals", level: "", span: 7, days: 127, minutes: 120 };
async function make(u: string, d = want) { const r = await ai.askForPlan(q, u, d, D(0)); if (typeof r === "string") return r; await ai.draftPlan(q, r.id, d, D(0)); return p.newPlan(q, u, D(0)); }

test("a goal becomes a draft with real sources", async () => {
  answer = () => "Sure!\n```json\n" + JSON.stringify(days(7, [1, 9, "2", 1])) + "\n```";
  const u = await person(), plan = (await make(u)) as p.Plan, topics = await p.topicsOf(q, plan.id);
  assert.deepEqual([plan.state, plan.count, plan.base, plan.note], ["draft", 7, 95, "It fits."]);
  assert.deepEqual([topics[0], plan.sources], [{ topic: "T1", task: "Read", sources: [{ title: "Syllabus", url: "https://uni.example/s" }], exam: null, exam_id: null, done: false }, [{ title: "Syllabus", url: "https://uni.example/s" }]]);
  assert.equal(calls.filter((c) => c.url.endsWith("/search")).length, 3);
  assert.equal(await p.usePlan(q, u, D(0), "friends"), true);
  assert.equal((await make(u) as p.Plan).goal, want.goal, "another one next to it"); await p.dropDraft(q, u);
  await q("update plans set exams = true where state = 'active' and user_id = $1", [u]); assert.match(String(await ai.askForPlan(q, u, { ...want, exams: true }, D(0))), /already have a plan/);
  await q("insert into plans (user_id, goal, weeks, days, minutes, state, created_at) select $1, 'More', 1, 127, 60, 'active', now() - interval '40 days' from generate_series(1, 4)", [u]); assert.match(String(await ai.askForPlan(q, u, want, D(0))), /5 plans going/);
});
test("a few missing days are filled, a bad answer is asked for once more, then it says so", async () => {
  answer = () => days(6);
  assert.equal((await p.topicsOf(q, ((await make(await person())) as p.Plan).id)).at(-1)!.topic, "Catch up");
  let k = 0; answer = () => (k++ ? days(7) : "sorry");
  assert.equal(((await make(await person())) as p.Plan).state, "draft"); assert.equal(k, 2);
  answer = () => days(3);
  const u = await person(), bad = (await make(u)) as p.Plan;
  assert.deepEqual([bad.state, bad.count], ["failed", 0]); assert.match(bad.problem!, /Try again/);
  answer = () => days(9);
  const again = (await make(u)) as p.Plan; assert.deepEqual([again.state, again.count], ["draft", 7]);
});
test("ten new plans in 30 days, failed ones don't use them up, and whoever runs the site gets more", async () => {
  const u = await person();
  answer = () => new Response("no", { status: 500 }); await make(u);
  answer = () => days(7); assert.equal(typeof (await make(u)), "object"); assert.deepEqual(await p.plansLeft(q, u), { most: 10, left: 9, why: "20 tries" });
  await q("insert into plans (user_id, goal, level, weeks, days, minutes, state) select $1, 'x', '', 1, 127, 60, 'ended' from generate_series(1, 9)", [u]);
  assert.match(String(await make(u)), /10 new plans/); assert.equal((await p.plansLeft(q, await person())).left, 10);
  await q("update users set runs_group = true where id = $1", [u]); assert.equal((await p.plansLeft(q, u)).left, 40); assert.equal(typeof (await make(u)), "object"); await q("update users set runs_group = false where id = $1", [u]);
});
test("only one is written at a time, and one that never came back can be tried again", async () => {
  const u = await person(); await ai.askForPlan(q, u, want, D(0));
  assert.match(String(await ai.askForPlan(q, u, want, D(0))), /already being written/);
  await q("update plans set created_at = now() - interval '7 minutes' where user_id = $1", [u]);
  assert.equal((await p.newPlan(q, u, D(0)))!.state, "failed");
  answer = () => days(7); assert.equal(((await make(u)) as p.Plan).state, "draft");
});
test("fewer topics keeps what's done and makes the rest fit", async () => {
  answer = (b) => days(Number(/exactly (\d+) days/.exec(b.messages[1].content)![1]));
  const u = await person(); await make(u, { ...want, span: 14 }); await p.usePlan(q, u, D(0), "friends");
  assert.equal(await ai.startTrim(q, u, D(0)), false, "it still fits");
  await q("insert into sessions (goal_id, day, added_minutes) select id, $2::date, 100 from goals where user_id = $1", [u, D(0)]);
  await p.settle(q, u, D(8));
  assert.equal(await ai.startTrim(q, u, D(8)), true); assert.equal(await ai.startTrim(q, u, D(8)), false, "already on it");
  await ai.trimPlan(q, u, D(8));
  const now = (await p.activePlan(q, u, D(8)))!;
  assert.deepEqual([now.trimming, now.count, p.pace(now, D(8)).fits], [false, 8, true]); // 2 kept, 6 for the 6 days left
  await q("delete from sessions"); answer = () => "no"; await p.settle(q, u, D(12));
  assert.equal(await ai.startTrim(q, u, D(12)), true); await ai.trimPlan(q, u, D(12));
  const same = (await p.activePlan(q, u, D(12)))!; assert.deepEqual([same.count, same.trimming], [8, false]); assert.match(same.problem!, /as it was/);
});
test("with lectures it looks for practice, not a syllabus, and lists no pages it didn't use", async () => {
  answer = (b) => (b.messages[0].content.includes('"hard"') ? { lectures: [{ n: 1, hard: 2, hours: 5 }] } : days(Number(/exactly (\d+) days/.exec(b.messages[1].content)![1]), []));
  const lectures = [{ name: "Recovery", pages: 30, words: 900, text: "Log-based recovery" }], plan = (await make(await person(), { ...want, lectures })) as p.Plan, asked = calls.filter((c) => c.url.endsWith("/search")).map((c) => c.body.query);
  assert.equal(plan.state, "draft"); assert.deepEqual(asked, ["Physics finals explained with examples", "Physics finals practice problems with solutions"]); assert.deepEqual(plan.sources, []);
  assert.deepEqual(ai.extras("dbw", [{ ...lectures[0], about: "database recovery" }, { ...lectures[0], about: "database recovery" }, { ...lectures[0], about: "SQL joins" }])[0], "database recovery, SQL joins explained with examples");
  assert.equal(ai.readWeights('{"lectures":[{"n":1,"hours":2,"hard":1,"about":"  log recovery "}]}', lectures)[0].about, "log recovery");
  assert.ok(((await make(await person())) as p.Plan).sources.length, "without lectures the pages are still listed");
});
const course = "https://www.udemy.example/course/ml-bootcamp", LESSON = `${course}/learn/lecture/44080290#overview`;
const opens = (urls: string[]) => { const was = globalThis.fetch; globalThis.fetch = (async (url: any, o: any) => { if (!String(url).endsWith("/extract")) return was(url, o); const body = JSON.parse(o.body); calls.push({ url: String(url), body }); return Response.json({ results: body.urls.filter((u: string) => urls.includes(u) || !u.endsWith("#overview")).map((u: string) => ({ url: u, title: urls.includes(u) ? "ML Bootcamp | Udemy" : "Learn Anything | Udemy", raw_content: "![logo](https://x.example/a.png) [Python lists](https://x.example/b) and tuples. ".repeat(20) })) }); }) as any; };
// Like the real one: without a sign-in every lesson answers with the front page.
test("a link is opened, also when it's a lesson behind a sign-in, and the plan is written from that course", async () => {
  opens([course]); answer = () => days(7, [1]);
  const clean = p.cleanPlan({ goal: "AI/ML course", level: `Beginner. ${LESSON}`, span: 7, days: [0, 1, 2, 3, 4, 5, 6], minutes: 120 }, D(0)) as p.PlanInput, plan = (await make(await person(), clean)) as p.Plan;
  assert.deepEqual([plan.goal, plan.sources], ["AI/ML course", [{ title: "ML Bootcamp", url: course }]]);
  assert.deepEqual(calls.filter((c) => c.url.endsWith("/search")).map((c) => c.body.query), ["ML Bootcamp curriculum sections total hours", "ML Bootcamp syllabus"]);
  const asked = calls.at(-1)!.body.messages; assert.match(asked[1].content, /\[1\] \(their link\) ML Bootcamp\nPython lists and tuples/); assert.match(asked[0].content, /the plan is that course/);
  const only = p.cleanPlan({ goal: LESSON, level: "", span: 7, days: [0, 1, 2, 3, 4, 5, 6], minutes: 120 }, D(0)) as p.PlanInput; assert.equal(only.level, LESSON.split(" ")[0]);
  assert.equal(((await make(await person(), only)) as p.Plan).goal, "ML Bootcamp", "only a link: the page names the plan");
});
test("of a page about the very course they linked, the whole list of sections is used", async () => {
  opens([course]); const was = globalThis.fetch, md = `# ML Bootcamp\nAn overview.\n\n### Syllabus\n\n${Array.from({ length: 49 }, (_, i) => `* Section ${i + 1}`).join("\n")}`;
  globalThis.fetch = (async (url: any, o: any) => (String(url).endsWith("/search") ? Response.json({ results: [{ title: "ML, Bootcamp", url: "https://other.example/c", content: "Another one", raw_content: md }, { title: "Online Course: ML Bootcamp", url: "https://list.example/c", content: "few lines", raw_content: md }] }) : was(url, o))) as any;
  let k = 0; answer = (b) => (b.messages[0].content.includes('"skip"') ? { hours: { 1: 1, 49: 9 }, skip: Array.from({ length: 43 }, (_, i) => i + 2), missing: [{ name: "LessonX", after: 45, hours: 3 }] } : k++ ? { note: "", days: ["1", "Section 46", "LessonX", "Section 47", "Section 48", "Section 49", "Section 49"].map((x, i) => ({ topic: `${x} ${i} Section`, task: "Watch", sources: [1] })) } : { note: "", days: Array.from({ length: 7 }, (_, i) => ({ topic: `Other${i}`, task: "Watch" })) });
  await make(await person(), { ...want, level: LESSON }); assert.equal(k, 2, "one that doesn't follow the course is asked for again"); const asked = calls.at(-1)!.body.messages[1].content;
  assert.match(asked, /\[2\] \(its sections\) Online Course: ML Bootcamp\n### Syllabus \* Section 1 .*\* Section 49/); assert.match(asked, /Day 1: Section 1\nDay 2: Section 45\nDay 3: LessonX\nDay 4: Section 46\nDay 5: Section 47\nDay 6: Section 48\nDay 7: Section 49\n.*guess: LessonX\./);
});
test("a course's sections are shared over the days in order, none left out and no day empty", () => {
  const all = Array.from({ length: 52 }, (_, i) => ({ name: `S${i}`, hours: 1 + (i * 7) % 5 + (i === 20 ? 30 : 0) }));
  for (const n of [1, 2, 7, 30, 51, 52, 60, 200]) { const on = ai.share(all, n), flat = [...new Set(on.flat().map((s) => s.split(" ")[0]))]; assert.equal(on.length, n); assert.ok(on.every((d) => d.length), `${n} days`); assert.deepEqual(flat, all.map((s) => s.name)); }
  assert.ok(ai.share(all, 60).filter(([s]) => s.startsWith("S20")).length > 3);
});
test("a link that can't be opened is said, and there's still a plan", async () => {
  opens([]); answer = () => days(7);
  const plan = (await make(await person(), { ...want, level: LESSON })) as p.Plan;
  assert.equal(plan.state, "draft"); assert.match((await q("select text from plan_chat where plan_id = $1", [plan.id]))[0].text, /couldn't open https:\/\/www\.udemy/);
});
test("links in what someone typed", () => {
  assert.deepEqual(p.linksIn("see (https://a.example/x). and https://a.example/x, https://b.example/y?list=1"), ["https://a.example/x", "https://b.example/y?list=1"]);
  assert.deepEqual([p.linksIn("no links, http://"), p.unlinked("Learn https://a.example/x Rust")], [[], "Learn Rust"]);
});
test("an answer written twice, or with braces in its words, is still read", () => {
  const one = '{"lectures":[{"n":1,"hours":5,"hard":3,"about":"sets {a, b} and \\"trees\\""}]}', all = [{ name: "A", pages: 9, words: 90, text: "" }];
  for (const a of [one, `${one}\n\n${one}`, `Here you go:\n${one}\nDone }`]) assert.equal(ai.readWeights(a, all)[0].hours, 5); assert.throws(() => ai.firstJson('{"a": 1')); assert.throws(() => ai.firstJson("no"));
});
