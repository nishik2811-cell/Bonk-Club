import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateRawSync, gunzipSync } from "node:zlib";
import { test } from "node:test";
import { isAssignment, brief, cleanLectures, lectureDay, inOrder, filesOn, lecturesAsk, missed, orderOf, outline, readLecture, isPaper, spots, whereIs, type Lecture } from "../lib/lectures.ts";
import { readWeights } from "../lib/planner.ts";

// The smallest zip that works, with one packed file per name.
function zip(files: [string, string][]) {
  const parts: Buffer[] = [], list: Buffer[] = []; let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), d = deflateRawSync(text), a = Buffer.alloc(30), c = Buffer.alloc(46);
    a.writeUInt32LE(0x04034b50); a.writeUInt16LE(8, 8); a.writeUInt32LE(d.length, 18); a.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(a, n, d); list.push(c, n); at += 30 + n.length + d.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, ...list, end]));
}
const slide = (t: string) => `<p:sld><a:t>${t}</a:t><a:t>more</a:t></p:sld>`;

test("a PowerPoint is read slide by slide, in order", async () => {
  const l = (await readLecture(new File([zip([["ppt/slides/slide10.xml", slide("Last")], ["ppt/slides/slide2.xml", slide("B &amp; C")], ["ppt/slides/slide1.xml", slide("Intro")], ["ppt/notes.xml", "x"]])], "Lecture 1.pptx"))) as Lecture;
  assert.deepEqual(l, { name: "Lecture 1", pages: 3, words: 8, text: "1: Intro more | 2: B & C more | 3: Last more" });
  assert.match(String(await readLecture(new File(["hello"], "bad.pptx"))), /couldn't be read/); assert.match(String(await readLecture(new File(["x"], "old.ppt"))), /couldn't be read/);
});
test("an old PowerPoint is read in the order it's shown, with what was typed in boxes", async () => {
  const l = (await readLecture(new File([gunzipSync(readFileSync(new URL("./old.ppt.gz", import.meta.url)))], "Unit 2.ppt"))) as Lecture;
  assert.deepEqual([l.name, l.pages], ["Unit 2", 3]); assert.match(l.text, /^1: .*Threaded trees.* \| 2: .*Leftist trees.*meld.* \| 3: .*Loser trees/);
});
test("what's on every slide doesn't use up the room", () => {
  const l = outline("A.pdf", 6, ["Trees", "Heaps", "Graphs", "Tries", "Sorting", "Hashing"].map((t, i) => `Dept of CS Data Structures 2026 ${t} by hand ${i}`)); assert.match(l.text, /^1: Trees by hand 0 \| 2: Heaps by hand 1/); assert.equal(l.words, 60);
  const all = Array.from({ length: 20 }, (_, i) => outline(`L${i}`, 60, Array.from({ length: 60 }, (_, n) => `Page${n} ${"abc ".repeat(200)}x${n}`))); assert.ok(brief(all[0], 20).length <= 3000 && /60: Page59/.test(brief(all[0], 20)) && lecturesAsk(all, 60, 40).length < 75000);
});
test("a long file still fits, start to end", () => {
  const l = outline("Big.pdf", 700, Array.from({ length: 400 }, (_, i) => `Heading ${i + 1} ${"word ".repeat(200)}`));
  assert.ok(l.text.length <= 12000 && /\b39\d: Heading/.test(l.text), l.text.slice(-60)); assert.equal(l.pages, 700);
});
test("only what a lecture should have is kept from what's sent", () => {
  assert.deepEqual(cleanLectures("{bad"), []); assert.deepEqual(cleanLectures('{"a":1}'), []);
  assert.deepEqual(cleanLectures(JSON.stringify([{ name: "A\u0000", pages: 10, words: -4, text: "x".repeat(20000), hours: 500, hard: 9 }, { name: "", pages: 3 }, { name: "B" }, null])), [{ name: "A", pages: 10, words: 0, text: "x".repeat(12000) }]);
  assert.equal(cleanLectures(JSON.stringify(Array(50).fill({ name: "A", pages: 1 }))).length, 40);
});
test("long and hard lectures get more of the plan, and short ones share", () => {
  const l = (name: string, hours: number, hard: 1 | 2 | 3): Lecture => ({ name, pages: 40, words: 900, text: "1: Intro", hours, hard }), all = [l("Joins", 1.5, 1), l("Normal forms", 6, 3), l("Intro", 0.5, 1)];
  assert.deepEqual(spots(all, 90, 14), [[1, 1], [2, 5], [6, 6]]); const ask = lecturesAsk(all, 90, 14);
  assert.match(ask, /"Normal forms", 40 pages, hard, about 6 h\./); assert.match(ask, /Entry 1: "Joins", pages 1 to 40\nEntry 2: "Normal forms", pages 1 to 10\n/); assert.match(ask, /Entry 6: "Intro".*\nEntry 7: practise and revise/);
  assert.deepEqual(spots(all, 90, 3), [[1, 1], [1, 3], [3, 3]]); assert.deepEqual(spots(Array(9).fill(all[0]), 90, 2).map((x) => x[0]), [1, 1, 1, 1, 2, 2, 2, 2, 2], 'more lectures than days: they share'); assert.equal(lecturesAsk([], 90, 3), "");
});
test("left empty, the time a day comes from the lectures", () => {
  const all = [{ name: "A", pages: 60, words: 900, text: "", hours: 16 }]; assert.deepEqual(lectureDay(all, 7), { minutes: 220, why: "Your lectures take about 16 hours to learn, plus some practice and revision." });
  assert.equal(lectureDay(all, 1).minutes, 600); assert.match(lectureDay(all, 1).why, /more than fits/); assert.equal(lectureDay(all, 300).minutes, 25);
});
test("what the planner thinks of each lecture is checked, and guessed where it says nothing", () => {
  const all = cleanLectures(JSON.stringify([{ name: "A", pages: 60, words: 100 }, { name: "B", pages: 60, words: 100 }, { name: "C", pages: 5, words: 10 }])), exams = [{ id: "7" }] as any;
  const got = readWeights('{"lectures":[{"n":1,"hours":99,"hard":3,"subject":1},{"n":3,"hours":"lots","hard":8,"subject":4}]}', all, exams).map((l) => [l.hours, l.hard, l.exam]);
  assert.deepEqual(got, [[12, 3, "7"], [2, 2, null], [0.25, 2, null]]); assert.throws(() => readWeights("{}", all));
});
test("lectures go by their number, whichever was added first", () => {
  const names = (...n: string[]) => inOrder(n.map((name) => ({ name, pages: 9, words: 90, text: "" }))).map((l) => l.name);
  assert.deepEqual(names("L30 Transaction-1", "L31 Transaction-2", "L27 FD-1", "L9 ER"), ["L9 ER", "L27 FD-1", "L30 Transaction-1", "L31 Transaction-2"]);
  assert.deepEqual(names("Unit 2 L1", "Unit 1 L5", "Unit 1"), ["Unit 1", "Unit 1 L5", "Unit 2 L1"]); assert.deepEqual(names("Joins", "L2", "Algebra"), ["Joins", "L2", "Algebra"]);
  const l = (name: string, at?: number, place?: number) => ({ name, pages: 9, words: 90, text: "", at, place }), to = (...all: Lecture[]) => orderOf(all)?.map((x) => x.name);
  assert.deepEqual(to(l("Joins", 300), l("L2", 100), l("Algebra", 200)), ["L2", "Algebra", "Joins"], "by the day they were uploaded"); assert.deepEqual(to(l("L2", 1), l("L1", 9)), ["L1", "L2"], "numbers come first");
  assert.equal(to(l("Joins", 300), l("Algebra")), undefined); assert.equal(to(l("Joins", 5), l("Algebra", 5)), undefined); assert.deepEqual(to(l("L1", 1), l("L2", 2, 2), l("L3", 3, 1)), ["L3", "L2", "L1"], "what they said wins");
  assert.equal(cleanLectures(JSON.stringify([{ ...l("A", 1766000000000), place: 3 }]))[0].at, 1766000000000); assert.ok(!("place" in cleanLectures(JSON.stringify([l("A", 1, 3)]))[0]));
  assert.match(lecturesAsk(["L30 B", "L27 A"].map((name) => ({ name, pages: 9, words: 90, text: "" })), 45, 9), /"L27 A"[^]*"L30 B"/);
});
test("question papers come after the lectures, and get their own place", () => {
  const l = (name: string, hours = 2, more = {}): Lecture => ({ name, pages: 9, words: 90, text: "1: x", hours, ...more }), all = [l("T1 Q. Paper", 1), l("L30 B"), l("Old test", 1, { paper: true }), l("L27 A")];
  assert.deepEqual(inOrder(all).map((x) => x.name), ["L27 A", "L30 B", "T1 Q. Paper", "Old test"]); assert.deepEqual(["Paper on tries", "Question Paper 2024", "PYQ", "Past papers", "Newspapers"].map((n) => isPaper(l(n))), [false, true, true, true, false]);
  assert.match(lecturesAsk(all, 60, 8), /Entry 1: "L27 A", pages 1 to 5\nEntry 2: "L27 A", pages 6 to 9\nEntry 3: "L30 B".*\n.*\nEntry 5: solve "T1 Q\. Paper"\nEntry 6: solve "Old test"\nEntry 7: practise/);
  assert.match(lecturesAsk([l("A", 2, { exam: "1" }), l("B", 1, { exam: "2" }), l("C")], 60, 5, [{ id: "1", days: 3 }, { id: "2", days: 2 }]), /Subject 1, entry 2: "A", pages 6 to 9\nSubject 1, entry 3: practise.*\nSubject 2, entry 1: "B", pages 1 to 9\n.*\nWherever it fits best: "C"/);
  const t = (...names: string[]) => names.map((n) => ({ topic: "x", task: n })), two = [l("L27 A"), l("L30 B")];
  assert.deepEqual([missed(two, t("L27", "L27", "L30", "L30", "-", "-"), 60).length, missed(two, t("L27", "L27", "L27", "L27", "L27", "revise L27 and L30"), 60).map((x) => x.name)], [0, ["L30 B"]], "only revising it at the end isn't enough");
});
test("it knows which topics a lecture is in", () => {
  const t = (task: string) => ({ topic: "x", task }), names = ["L27 FD-1.pdf", "T1 Q. Paper", "Unit 3 SQL", "Unit 3 Joins"].map((name) => ({ name, pages: 9, words: 90, text: "" }));
  assert.deepEqual(whereIs(names, [t("L27, pages 1-9"), t("Do T1 Q Paper"), t("Read Unit 3 joins"), t("L270 and T12")]), [[0], [1], [], [2]]);
});
test("two exams can both have a Unit 1", () => {
  const l = (exam: string) => ({ name: "Unit 1", pages: 9, words: 90, text: "", exam }), t = (exam_id: string) => ({ topic: "Sets", task: "Read Unit 1", exam_id });
  assert.deepEqual(whereIs([l("1"), l("2")], [t("1"), t("1"), t("2")]), [[0, 1], [2]]);
});

test("Word files, old and new, and plain text are read", async () => {
  const old = (await readLecture(new File([gunzipSync(readFileSync(new URL("./old.doc.gz", import.meta.url)))], "DBW Assignment 3.doc"))) as Lecture;
  assert.equal(old.name, "DBW Assignment 3"); assert.match(old.text, /tables Student & Course.*Roll Name 21 दिल्ली See the manual.*GROUP BY and HAVING/); assert.doesNotMatch(old.text, /HYPERLINK/);
  const p = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`, body = `${p("Lab &amp; SQL")}<w:p><w:r><w:br w:type="page"/></w:r></w:p><mc:Choice>${p("Box")}</mc:Choice><mc:Fallback>${p("Box")}</mc:Fallback><w:tbl/>`;
  const l = (await readLecture(new File([zip([["word/document.xml", body], ["word/styles.xml", p("no")]])], "Lab 4.docx"))) as Lecture; assert.deepEqual([l.pages, l.text], [2, "1: Lab & SQL | 2: Box"]);
  assert.equal(((await readLecture(new File(["a ".repeat(800)], "q.sql"))) as Lecture).pages, 3);
  assert.match(String(await readLecture(new File([new Uint8Array([0, 255])], "a.zip"))), /can't be|isn't a kind/); assert.match(String(await readLecture(new File(["x"], "bad.doc"))), /couldn't be read/); assert.match(String(await readLecture(new File([zip([["word/document.xml", "<w:p/>"]])], "e.docx"))), /no words/);
});
test("assignments are known by their name, and are for solving", () => {
  assert.deepEqual(["DBW_Assignment-3", "LAB03", "lab no. 5", "HW2", "Lab Sheet 1", "Assignment 2 solutions", "Marks of Assignment 1", "Lecture 4 labels", "Collaborate 5"].map(isAssignment), [true, true, true, true, true, false, false, false, false]);
  const l = (name: string) => ({ name, pages: 2, words: 9, text: "" }); assert.deepEqual(inOrder([l("Assignment 1"), l("L2 Joins"), l("L1 SQL")]).map((x) => x.name), ["L1 SQL", "L2 Joins", "Assignment 1"]);
});
test("a topic knows which file it's from, and only a real file id is kept", () => {
  const l = (name: string, file?: string, exam?: string) => ({ name, pages: 9, words: 90, text: "", file, exam }), all = [l("Unit 1", "f1", "1"), l("Unit 1", "f2", "2"), l("From my laptop")], t = (topic: string, exam_id?: string) => ({ topic, task: "Read it", exam_id });
  assert.deepEqual(filesOn(all, [t("Unit 1: sets", "2"), t("From my laptop"), t("Revision")]).map((x) => x.map((f) => f.file)), [["f2"], [], []]);
  assert.deepEqual(cleanLectures(JSON.stringify([l("A", "1a_B-c"), l("B", "x&y=/../z"), l("C")])).map((x) => x.file), ["1a_B-c", undefined, undefined]);
});
