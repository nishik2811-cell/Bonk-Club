import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { localDb, type Query } from "../lib/db.ts";
import * as t from "../lib/timetable.ts";

let q: Query, sent: any[] = [], reply = ""; const real = globalThis.fetch, says = console.error;
before(async () => {
  q = await localDb(); process.env.NVIDIA_API_KEY = "nv"; console.error = () => {};
  globalThis.fetch = (async (_: any, o: any) => { sent.push(JSON.parse(o.body)); return Response.json({ choices: [{ message: { content: reply } }] }); }) as any;
});
after(() => { globalThis.fetch = real; console.error = says; });
let n = 0; const person = async () => String((await q("insert into users (name, email, email_verified_at) values ('T', $1, now()) returning id", [`t${++n}@example.com`]))[0].id);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), one = { day: "Mon", from: "9:00", to: "09:50", name: "Maths", kind: "Lecture", teacher: "ABC", room: "G1" };

test("a photo becomes classes: afternoons, breaks and gaps are understood, nonsense is left out", async () => {
  reply = "Here:\n```json\n" + JSON.stringify({ classes: [{ ...one, day: "tuesday", from: "02:00", to: "2:50" }, one, { day: "Monday", from: "12:00", to: "1:00", kind: "break" }, { ...one, from: "11:00 AM", to: "1:00 pm", teacher: null, kind: "party" },
    { ...one, day: "Someday" }, { ...one, day: "" }, { ...one, from: "25:00" }, { ...one, name: "" }, null] }) + "\n```";
  const u = await person(), got = (await t.readPhoto(q, u, jpeg, " B4\n")) as t.Class[];
  assert.deepEqual(got.map((c) => [c.day, t.clock(c.from), t.clock(c.to), c.name, c.kind, c.teacher]), [[0, "09:00", "09:50", "Maths", "lecture", "ABC"], [0, "11:00", "13:00", "Maths", "other", ""], [0, "12:00", "13:00", "Break", "break", ""], [1, "14:00", "14:50", "Maths", "lecture", "ABC"]]);
  const [text, image] = sent.at(-1).messages[1].content; assert.match(text.text, /B4$/); assert.match(image.image_url.url, /^data:image\/jpeg;base64,\/9j\//);
  assert.deepEqual(await t.timetableOf(q, u), [], "nothing is saved until it's been checked");
});
test("saving replaces the whole timetable, and only that person's", async () => {
  const a = await person(), b = await person(), c = t.cleanClasses([{ day: 0, from: 540, to: 600, name: "  Maths ", kind: "lab", extra: 1 }]);
  await t.saveTimetable(q, a, c); await t.saveTimetable(q, b, []); assert.deepEqual(await t.timetableOf(q, a), [{ day: 0, from: 540, to: 600, name: "Maths", kind: "lab", teacher: "", room: "" }]);
  await t.saveTimetable(q, a, []); assert.deepEqual(await t.timetableOf(q, a), []);
  assert.equal(t.cleanClasses(Array(500).fill(c[0])).length, t.MOST_CLASSES);
});
test("a bad answer is asked for once more, other files aren't sent, and there's a monthly limit", async () => {
  const u = await person(); reply = "sorry"; sent = [];
  assert.match(String(await t.readPhoto(q, u, jpeg, "")), /couldn't read/); assert.equal(sent.length, 2);
  assert.match(String(await t.readPhoto(q, u, new Uint8Array([1, 2, 3]), "")), /didn't work/); assert.equal(sent.length, 2);
  reply = JSON.stringify({ classes: [one] }); for (let i = 1; i < t.READS_A_MONTH; i++) assert.equal(typeof (await t.readPhoto(q, u, jpeg, "")), "object");
  assert.match(String(await t.readPhoto(q, u, jpeg, "")), /limit/);
  await q("update timetables set month = '2020-01' where user_id = $1", [u]); assert.equal(typeof (await t.readPhoto(q, u, jpeg, "")), "object");
});
test("when the AI is down it says so, and that try isn't counted", async () => {
  const u = await person(), was = globalThis.fetch, reads = async () => (await q("select reads from timetables where user_id = $1", [u]))[0].reads;
  try {
    for (const down of [async () => new Response("no", { status: 503 }), async () => { throw new DOMException("late", "TimeoutError"); }, async () => { throw new TypeError("fetch failed"); }]) {
      globalThis.fetch = down as any; assert.match(String(await t.readPhoto(q, u, jpeg, "")), /isn't answering/); assert.equal(await reads(), 0);
    }
    globalThis.fetch = (async () => new Response("no", { status: 400 })) as any; assert.match(String(await t.readPhoto(q, u, jpeg, "")), /couldn't read/); assert.equal(await reads(), 1);
  } finally { globalThis.fetch = was; }
});
test("a whole week can be typed into an empty timetable, a line for each day", async () => {
  const u = await person(); reply = JSON.stringify({ say: "Added 2.", remove: [], change: [], add: [{ day: "Tuesday", starts: "14:00", ends: "16:00", name: "Lab", kind: "lab" }, { day: "Monday", starts: "09:00", ends: "10:00", name: "Physics", kind: "lecture", room: "G1" }] });
  const r = (await t.talk(q, u, `Monday:  Physics 9 to 10\r\n\nTuesday: lab 2 to 4\n${"x".repeat(9000)}`, [], [])) as { classes: t.Class[] };
  assert.deepEqual(r.classes.map((c) => [c.day, c.from, c.name]), [[0, 540, "Physics"], [1, 840, "Lab"]]); assert.deepEqual(await t.timetableOf(q, u), [], "nothing is saved until it's been checked");
  const ask = sent.at(-1).messages[1].content; assert.match(ask, /It's empty[^]*They say: Monday: Physics 9 to 10\nTuesday: lab 2 to 4\nx/); assert.ok(ask.length < 4200);
  assert.match(String(await t.talk(q, u, " \n ", [], [])), /Type/);
  reply = JSON.stringify({ untimed: ["Maths"], say: "Added Maths.", add: [{ day: "Monday", starts: "09:00", ends: "10:00", name: "Maths", kind: "lecture" }] });
  const asked = (await t.talk(q, u, "maths on monday", [], [])) as { say: string; classes?: t.Class[] }; assert.match(asked.say, /start time for Maths\./); assert.equal(asked.classes, undefined, "times it made up aren't used");
});
test("when NVIDIA is down a photo goes to Gemini, if there's a key for it, and typed classes never do", async () => {
  const u = await person(), was = globalThis.fetch; let google = 200, answer = JSON.stringify({ classes: [one] }), asked: { url: string; key: string; body: any }[] = [];
  const reads = async () => (await q("select reads from timetables where user_id = $1", [u]))[0].reads, hosts = () => asked.splice(0).map((a) => new URL(a.url).host.split(".")[0]);
  globalThis.fetch = (async (url: any, o: any) => { asked.push({ url: String(url), key: o.headers.authorization, body: JSON.parse(o.body) }); return String(url).includes("google") ? google === 200 ? Response.json({ choices: [{ message: { content: answer } }] }) : new Response("no", { status: google }) : new Response("no", { status: 503 }); }) as any;
  try {
    assert.match(String(await t.readPhoto(q, u, jpeg, "")), /isn't answering/); assert.deepEqual(hosts(), ["integrate", "integrate"], "no key, no Google");
    process.env.GEMINI_API_KEY = "gem"; assert.equal((await t.readPhoto(q, u, jpeg, "B4") as t.Class[])[0].name, "Maths"); assert.equal(await reads(), 1);
    const sentTo = asked.at(-1)!; assert.equal(sentTo.key, "Bearer gem"); assert.match(JSON.stringify(sentTo.body.messages), /B4.*data:image/); assert.deepEqual(hosts(), ["integrate", "generativelanguage"]);
    google = 429; assert.match(String(await t.readPhoto(q, u, jpeg, "")), /isn't answering/); assert.deepEqual(asked.splice(0).map((a) => a.body.model.split("-").slice(-1)[0]), ["a12b", "helium", "lite"], "a busy model is followed by a lighter one"); assert.equal(await reads(), 1, "not counted when neither answers");
    google = 200; answer = "sorry"; assert.match(String(await t.readPhoto(q, u, jpeg, "")), /couldn't read/); hosts();
    assert.equal(typeof (await t.talk(q, u, "maths monday 9", [], [])), "string"); assert.deepEqual(hosts(), ["integrate", "integrate"]);
  } finally { globalThis.fetch = was; delete process.env.GEMINI_API_KEY; }
});
test("the chat changes only what was asked, keeps the rest, and can't name a class that isn't there", async () => {
  const u = await person(), all = t.cleanClasses([{ day: 0, from: 540, to: 590, name: "Maths", kind: "lecture", teacher: "ABC", room: "G1" }, { day: 1, from: 600, to: 720, name: "Lab", kind: "lab" }]), tell = (j: object) => { reply = JSON.stringify(j); return t.talk(q, u, "x", all, [{ mine: true, text: "hi" }]) as Promise<{ say: string; classes?: t.Class[] }>; };
  const moved = await tell({ say: "Moved.", remove: [], change: [{ n: 1, day: "Tue", from: "3:00" }], add: [] });
  assert.deepEqual(moved.classes, [all[1], { ...all[0], day: 1, from: 900, to: 950 }]); assert.match(sent.at(-1).messages[1].content, /1\. Monday 09:00 to 09:50: Maths \(lecture, teacher ABC, room G1\)[^]*Them: hi/);
  assert.deepEqual((await tell({ say: "Moved.", change: [{ n: 1, day: "Wednesday", starts: "11:00", ends: "11:50" }] })).classes, [all[1], { ...all[0], day: 2, from: 660, to: 710 }], "what it's asked to write");
  assert.deepEqual((await tell({ say: "Done.", remove: [1], add: [{ ...one, name: "Physics" }] })).classes!.map((c) => c.name), ["Physics", "Lab"]);
  assert.equal((await tell({ say: "You have two." })).classes, undefined); assert.equal(typeof (await tell({ say: "Gone.", remove: [9] })), "string"); assert.equal(typeof (await tell({ say: "Moved.", change: [{ n: 1, day: "Someday" }] })), "string");
  for (const j of [{ say: "I added Lab to the end.", change: [{ n: 1 }] }, { say: "Added Lab.", change: [{ n: 1, name: "Maths" }] }, { say: "I've renamed it." }]) { sent = []; const r = await tell(j); assert.match(r.say, /^Nothing changed/, "it never says it did what it didn't"); assert.equal(r.classes, undefined); assert.equal(sent.length, 2, "it's asked once more"); }
  assert.equal((await tell({ say: "Done.", change: [{ n: 1, name: "Maths Lab" }] })).classes![0].name, "Maths Lab");
  assert.deepEqual(await t.timetableOf(q, u), []); await q("update timetables set talks = $2 where user_id = $1", [u, t.TALKS_A_MONTH]); assert.match(String(await tell({ say: "Hi." })), /limit/);
  reply = JSON.stringify({ classes: [one] }); assert.equal(typeof (await t.readPhoto(q, u, jpeg, "")), "object", "photos are counted on their own"); assert.match(String(await tell({ say: "Hi." })), /limit/);
});
