// Lecture files someone adds to a plan. They're read in the browser: only the name, the length and words from their pages are sent.
export type Lecture = { name: string; pages: number; words: number; text: string; hours?: number; hard?: 1 | 2 | 3; exam?: string | null; about?: string; at?: number; place?: number; paper?: boolean; file?: string }; // hours, hard and about: the planner's guess. at: when it was uploaded. place: where they said it goes. paper: questions to solve. file: which one it is at Google, to open it again
export const MOST_LECTURES = 40, MOST_FILE = 100e6;
const OUTLINE = 12000, MOST_PAGES = 400, FOR_ALL = 60000; // letters: from one lecture, and from all of them in one question to the AI
const tidy = (s: unknown, most: number) => (typeof s === "string" ? s : "").normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, most).trim();

// The department, course and teacher's name that sit on every slide would use up the room, so three words in a row that are on most pages are left out.
export function plainPages(pages: string[]): string[] {
  const split = pages.map((t) => t.match(/\S+/g) ?? []), key = (w: string[], i: number) => w.slice(i, i + 3).join(" "), on = new Map<string, number>();
  if (pages.length < 5) return pages;
  for (const w of split) for (const k of new Set(w.slice(2).map((_, i) => key(w, i)))) on.set(k, (on.get(k) ?? 0) + 1);
  const often = (w: string[], i: number) => i >= 0 && i + 3 <= w.length && on.get(key(w, i))! > pages.length * 0.6;
  return split.map((w) => w.filter((_, i) => !often(w, i) && !often(w, i - 1) && !often(w, i - 2)).join(" "));
}
export const nameOf = (file: string) => tidy(file.replace(/(\.(pdf|pptx?|docx?|txt))+$/i, ""), 80) || "Lecture";
// Going by its name: "DBW_Assignment-3", "Lab 4", "HW2", but not its solutions or marks.
export const isAssignment = (name: string) => /(?<![a-z])(assignments?|ass?gn(mt|ment)?|home[\s_-]?works?|hw|worksheets?|practicals?|experiments?|lab[\s_-]*(no\.?)?[\s_-]*\d+|(lab|problem|practice|tutorial)[\s_-]*(sheets?|works?|tasks?|exercises?|problems?|questions?|assignments?))(?![a-z])/i.test(name) && !/(?<![a-z])(solutions?|solved|answers?|marks|grades|results?)(?![a-z])/i.test(name);
// A question paper or an assignment is for solving, not for learning from, so it comes after the lectures.
export const isPaper = (l: Lecture) => Boolean(l.paper) || isAssignment(l.name) || /\bq(uestions?)?\W*papers?\b|\b(past|sample|model|old)\W*papers?\b|\bpyqs?\b|\bprevious\W*years?\b/i.test(l.name);
// The order they said, or else the numbers in the names (lecture 27 comes before lecture 30), or else the day each was uploaded.
// Nothing if there's no telling, and then the planner asks them.
export function orderOf(all: Lecture[]): Lecture[] | undefined {
  const last = (l: Lecture) => l.place ?? (isPaper(l) ? 1000 : 999); // ones added since go last
  if (all.some((l) => l.place)) return [...all].sort((a, b) => last(a) - last(b));
  const papers = all.filter(isPaper), first = byName(all.filter((l) => !isPaper(l)));
  return first && [...first, ...(byName(papers) ?? papers)];
}
function byName(all: Lecture[]): Lecture[] | undefined {
  const sorted = (by: (a: Lecture, b: Lecture) => number) => [...all].sort(by);
  if (all.length < 2) return all;
  const at = new Map(all.map((l) => [l, (l.name.match(/\d+/g) ?? []).map(Number)]));
  if ([...at.values()].every((n) => n.length)) return sorted((a, b) => { const x = at.get(a)!, y = at.get(b)!, i = x.findIndex((n, k) => n !== y[k]); return i < 0 ? x.length - y.length : x[i] - (y[i] ?? -1); });
  if (all.every((l) => l.at) && new Set(all.map((l) => l.at)).size > 1) return sorted((a, b) => a.at! - b.at!);
}
export const inOrder = (all: Lecture[]) => orderOf(all) ?? [...all.filter((l) => !isPaper(l)), ...all.filter(isPaper)];
export const askOrder = (all: Lecture[]) => `I can't tell which order your lectures go in: not all their names have a number, and I don't know when they were uploaded. For now it's ${all.filter((l) => !isPaper(l)).map((l) => l.name).join(", then ")}. Is that right? If not, tell me the order.`.slice(0, 1500);
// What each page says, with its number. A long file gets the start of each page, and a very long one skips some.
export function outline(name: string, all: number, pages: string[]): Lecture {
  const every = Math.ceil(pages.length / 200), room = Math.max(18, Math.floor((OUTLINE * every) / Math.max(1, pages.length)) - 8);
  const text = plainPages(pages).flatMap((t, i) => { const s = i % every ? "" : tidy(t, room); return s ? [`${i + 1}: ${s}`] : []; }).join(" | ");
  return { name: nameOf(name), pages: all, words: pages.reduce((n, t) => n + (t.match(/\S+/g)?.length ?? 0), 0), text: text.slice(0, OUTLINE) };
}

// The same, shorter, when there are many: every page keeps its start, so the end of a lecture isn't lost.
export function brief(l: Lecture, many: number) {
  const most = Math.floor(FOR_ALL / many), pages = l.text.split(" | "), each = Math.max(18, Math.floor(most / pages.length) - 3);
  return (l.text.length > most ? pages.map((p) => p.slice(0, each)).join(" | ").slice(0, most) : l.text) || "(no text could be read)";
}

// An old .ppt or .doc is a small disk of its own, in sectors, with a few files on it. The ones under 4 KB share a file, in small sectors.
const utf16 = new TextDecoder("utf-16le"), latin = new TextDecoder("latin1");
function oldDisk(b: Uint8Array): (name: string) => Uint8Array {
  const v = new DataView(b.buffer), u4 = (at: number) => v.getUint32(at, true);
  if (u4(0) !== 0xe011cfd0) throw new Error("not an old Office file");
  const size = 1 << v.getUint16(30, true), at = (sector: number) => (sector + 1) * size, per = size / 4, table = Array.from({ length: 109 }, (_, i) => u4(76 + i * 4));
  for (let s = u4(68), n = u4(72); n > 0; n--) { for (let i = 0; i < per - 1; i++) table.push(u4(at(s) + i * 4)); s = u4(at(s) + (per - 1) * 4); }
  const follow = (from: Uint8Array, start: number, size: number, skip: number, next: (s: number) => number) => { const all: number[] = []; for (let s = start; s < 0xfffffffa && all.length <= b.length / size; s = next(s)) all.push(s); const out = new Uint8Array(all.length * size); all.forEach((s, i) => out.set(from.subarray(s * size + skip, (s + 1) * size + skip), i * size)); return out; };
  const whole = (start: number) => follow(b, start, size, size, (s) => u4(at(table[Math.floor(s / per)]) + (s % per) * 4));
  const dir = whole(u4(48)), dv = new DataView(dir.buffer), shared = whole(dv.getUint32(116, true)), small = new DataView(whole(u4(60)).buffer);
  return (name) => {
    for (let e = 0; e < dir.length; e += 128) if (utf16.decode(dir.subarray(e, e + Math.max(0, dv.getUint16(e + 64, true) - 2))) === name) {
      const start = dv.getUint32(e + 116, true), long = dv.getUint32(e + 120, true);
      return (long < 4096 ? follow(shared, start, 64, 0, (s) => small.getUint32(s * 4, true)) : whole(start)).subarray(0, long);
    }
    throw new Error(`no ${name} in it`);
  };
}
// The document lists the slides in order; what's in the boxes someone drew is with each slide.
async function oldSlides(file: Blob): Promise<string[]> {
  const doc = oldDisk(new Uint8Array(await file.arrayBuffer()))("PowerPoint Document");
  const d = new DataView(doc.buffer, doc.byteOffset, doc.length), where = new Map<number, number>();
  const each = (from: number, to: number, on: (type: number, start: number, end: number, box: boolean, kind: number) => void) => { for (let p = from; p + 8 <= to;) { const first = d.getUint16(p, true), end = Math.min(to, p + 8 + d.getUint32(p + 4, true)); on(d.getUint16(p + 2, true), p + 8, end, (first & 15) === 15, first >> 4); p = end; } };
  const words = (from: number, to: number): string => { let out = ""; each(from, to, (type, s, e, box) => { out += type === 0xfa0 ? ` ${utf16.decode(doc.subarray(s, e))}` : type === 0xfa8 ? ` ${latin.decode(doc.subarray(s, e))}` : box ? words(s, e) : ""; }); return out; };
  let main: [number, number] | undefined;
  each(0, doc.length, (type, s, e) => {
    if (type === 0x3e8) main = [s, e]; // saved more than once: the last one counts
    if (type === 0x1772) for (let p = s; p + 4 <= e;) { const head = d.getUint32(p, true); p += 4; for (let i = 0; i < head >>> 20 && p + 4 <= e; i++, p += 4) where.set((head & 0xfffff) + i, d.getUint32(p, true)); }
  });
  const out: string[] = [];
  if (main) each(...main, (type, s, e, _, kind) => { if (type === 0xff0 && kind === 0) each(s, e, (t, a, z) => {
    if (t === 0x3f3) { const from = where.get(d.getUint32(a, true)); out.push(from !== undefined && from + 8 <= doc.length && d.getUint16(from + 2, true) === 0x3ee ? words(from + 8, Math.min(doc.length, from + 8 + d.getUint32(from + 4, true))) : ""); }
    else if (out.length && (t === 0xfa0 || t === 0xfa8)) out[out.length - 1] = `${(t === 0xfa0 ? utf16 : latin).decode(doc.subarray(a, z))} ${out[out.length - 1]}`;
  }); });
  return out;
}
// An old .doc keeps its words in pieces, some with one byte a letter and some with two. A second file on the disk says where they are.
async function oldWord(file: Blob): Promise<string[]> {
  const get = oldDisk(new Uint8Array(await file.arrayBuffer())), b = get("WordDocument"), v = new DataView(b.buffer, b.byteOffset, b.length), flags = v.getUint16(10, true);
  if (flags & 0x100) throw new Error("it has a password");
  const t = get(flags & 0x200 ? "1Table" : "0Table"), d = new DataView(t.buffer, t.byteOffset, t.length), most = v.getUint32(76, true); let p = v.getUint32(0x1a2, true), out = "";
  while (d.getUint8(p) === 1) p += 3 + d.getUint16(p + 1, true);
  const n = (d.getUint32(p + 1, true) - 4) / 12, from = p + 5, cp = (i: number) => Math.min(most, d.getUint32(from + i * 4, true));
  for (let i = 0; i < n; i++) { const at = d.getUint32(from + (n + 1) * 4 + i * 8 + 2, true), long = cp(i + 1) - cp(i), one = at & 0x40000000, start = one ? (at & 0x3fffffff) / 2 : at; out += (one ? latin : utf16).decode(b.subarray(start, start + long * (one ? 1 : 2))); }
  return inPages(out.replace(/\x13[^\x13-\x15]*\x14?/g, "")); // what a link or a page number is made from
}
// Word says where pages end only sometimes. Without that, it's about a page of words each.
function inPages(text: string): string[] {
  const pages = text.split("\f").filter((p) => p.trim()), words = text.match(/\S+/g) ?? [];
  return pages.length > 1 ? pages : Array.from({ length: Math.ceil(words.length / 350) }, (_, i) => words.slice(i * 350, (i + 1) * 350).join(" "));
}
// A .pptx or .docx is a zip with small files in it.
async function unzip(file: Blob, want: RegExp): Promise<{ name: string; xml: string }[]> {
  const b = new Uint8Array(await file.arrayBuffer()), v = new DataView(b.buffer), utf = new TextDecoder(), out: { name: string; xml: string }[] = [];
  let end = b.length - 22; while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  for (let i = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); i > 0; i--) {
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), long = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true), name = utf.decode(b.subarray(at + 46, at + 46 + long));
    if (want.test(name)) {
      const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), part = new Blob([b.slice(start, start + size)]);
      out.push({ name, xml: await (how === 8 ? new Response(part.stream().pipeThrough(new DecompressionStream("deflate-raw"))) : part).text() });
    }
    at += 46 + long + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}
const plain = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const slides = async (file: Blob) => (await unzip(file, /^ppt\/slides\/slide\d+\.xml$/)).map((s) => ({ n: Number(/\d+/.exec(s.name)![0]), text: plain([...s.xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" ")) })).sort((x, y) => x.n - y.n).map((s) => s.text); // ponytail: by file number, which is nearly always the order they're shown in
async function word(file: Blob): Promise<string[]> {
  const [doc] = await unzip(file, /^word\/document\.xml$/);
  if (!doc) throw new Error("not a .docx");
  const body = doc.xml.replace(/<mc:Fallback>.*?<\/mc:Fallback>/gs, ""); // a text box is in there twice
  return inPages(plain([...body.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<\/w:p>|<w:(?:tab|br|cr)\/>|(<w:lastRenderedPageBreak\/>|<w:br [^>]*w:type="page"[^>]*>)/g)].map((m) => (m[2] ? "\f" : m[1] ?? "\n")).join("")));
}
// Anything else that's only words: .txt, .sql, a program.
async function text(file: Blob): Promise<string[] | undefined> {
  try { const s = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); return s.includes("\0") ? undefined : inPages(s); } catch { return; }
}
export async function readLecture(file: File): Promise<Lecture | string> {
  if (file.size > MOST_FILE) return `${file.name} is too big.`;
  try {
    if (!/\.pdf$/i.test(file.name)) {
      const end = /\.(pptx?|docx?)$/i.exec(file.name)?.[1].toLowerCase(), all = await (end ? { ppt: oldSlides, pptx: slides, doc: oldWord, docx: word }[end]! : text)(file);
      if (!all) return `${file.name} isn't a kind of file that can be read here. Save it as a PDF first.`;
      return all.length ? outline(file.name, all.length, all) : `${file.name} has no words in it to read.`;
    }
    const pdf = await import("pdfjs-dist"); pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }), doc = await task.promise, pages: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, MOST_PAGES); i++) { const page = await doc.getPage(i); pages.push((await page.getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ")); page.cleanup(); }
    const n = doc.numPages; await task.destroy();
    return outline(file.name, n, pages);
  } catch { return `${file.name} couldn't be read. If it has a password, take that off first.`; }
}

// ---- on the server
export function cleanLectures(sent: string): Lecture[] {
  let all: unknown; try { all = JSON.parse(sent || "[]"); } catch { return []; }
  const whole = (n: unknown, most: number) => (Number.isInteger(n) ? Math.max(0, Math.min(most, n as number)) : 0);
  return (Array.isArray(all) ? all : []).slice(0, MOST_LECTURES).flatMap((l) => { const name = tidy(l?.name, 80), pages = whole(l?.pages, 5000); return name && pages ? [{ name, pages, words: whole(l.words, 2e6), text: tidy(l.text, OUTLINE), ...(whole(l.at, 4e12) ? { at: l.at } : {}), ...(typeof l.file === "string" && /^[\w-]{1,100}$/.test(l.file) ? { file: l.file } : {}) }] : []; });
}
// Without the planner's guess: a few minutes a page, more when there's a lot on it.
export const roughHours = (l: Lecture) => Math.max(0.25, Math.min(12, Math.round((Math.max(l.pages * 2, l.words / 60) / 60) * 4) / 4));
export const paperIs = (l: Lecture) => (isAssignment(l.name) ? "an assignment" : "a question paper");
const HARD = { 1: "easy", 2: "medium", 3: "hard" };
export const lectureText = (l: Lecture) => `"${l.name}", ${isPaper(l) ? `${paperIs(l)}, ` : ""}${l.pages} pages, ${HARD[l.hard ?? 2]}, about ${l.hours ?? roughHours(l)} h`;
// Which of the plan's entries each lecture gets, as [first, last]. Long and hard ones get more, and short ones share. Some room stays for practice and revision.
// Left to itself, the AI spends a whole plan on the first lecture.
export function spots(all: Lecture[], base: number, count: number): [number, number][] {
  const need = all.map((l) => ((l.hours ?? roughHours(l)) * 60) / base), room = count > 6 ? count * 0.85 : count, scale = Math.min(1, room / need.reduce((n, x) => n + x, 0)), fair = need.map((n) => n * scale);
  const own = fair.map((n, i) => (isPaper(all[i]) ? Math.max(1, n) : n)), share = own.reduce((n, x) => n + x, 0) <= count ? own : fair; // a paper has an entry to itself if there's room
  let sum = 0; const edges = [0, ...share.map((n, i) => { sum += n; return n >= 1 && (share[i + 1] ?? 1) >= 1 ? Math.round(sum) : Math.round(sum * 2) / 2; })];
  return share.map((_, i) => { const from = Math.min(count, Math.floor(edges[i]) + 1); return [from, Math.min(count, Math.max(from, Math.ceil(edges[i + 1])))]; });
}
// Which topics each lecture is in (two exams can both have a "Unit 1"), going by its name, or by the start of it with its number, like "L27".
export function whereIs(all: Lecture[], topics: { topic: string; task: string; exam_id?: string | null }[]): number[][] {
  const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `, names = all.map((l) => words(l.name)), said = topics.map((t) => words(`${t.topic} ${t.task}`));
  return names.map((name, i) => { const short = /^.*?\d\S* /.exec(name)?.[0], keys = short && names.filter((n) => n.startsWith(short)).length === 1 ? [name, short] : [name]; return said.flatMap((s, n) => (keys.some((k) => s.includes(k)) && !(all[i].exam && topics[n].exam_id && all[i].exam !== topics[n].exam_id) ? [n] : [])); });
}
export const fileLink = (l: Lecture) => `https://drive.google.com/open?id=${l.file}`;
// The files each topic is about, of those that are at Google.
export const filesOn = (all: Lecture[], topics: Parameters<typeof whereIs>[1]): Lecture[][] => { const at = whereIs(all, topics); return topics.map((_, n) => all.filter((l, i) => l.file && at[i].includes(n))); };
// How long to study each day to get through them, with a quarter on top for practice and revision. More than 8 hours a day helps nobody.
export function lectureDay(all: Lecture[], studyDays: number) {
  const hours = all.reduce((n, l) => n + (l.hours ?? roughHours(l)), 0), day = (hours * 60 * 1.25) / Math.max(1, studyDays), least = Math.max(20, Math.min(480, Math.ceil(day / 5) * 5));
  return { minutes: Math.ceil(least / 4) * 5, why: `Your lectures take about ${Math.round(hours)} ${Math.round(hours) === 1 ? "hour" : "hours"} to learn, plus some practice and revision.${day > 480 ? " That's more than fits, so this covers what matters most." : ""}` };
}
type Exams = { id: string; days: number }[];
// The lectures of each subject in order, with their entries. Without exams it's all one.
const grouped = (given: Lecture[], base: number, count: number, exams?: Exams) => (exams ? exams.map((e, i) => ({ all: inOrder(given.filter((l) => l.exam === e.id)), days: e.days, of: `Subject ${i + 1}, entry` })) : [{ all: inOrder(given), days: count, of: "Entry" }]).map((g) => ({ ...g, at: g.days ? spots(g.all, base, g.days) : [] }));
export function lecturesAsk(given: Lecture[], base: number, count: number, exams?: Exams) {
  if (!given.length) return "";
  const groups = grouped(given, base, count, exams), rest = given.filter((l) => !groups.some((g) => g.days && g.all.includes(l)));
  const entries = groups.flatMap(({ all, days, of, at }) => (all.length ? Array.from({ length: days }, (_, i) => {
    const on = all.flatMap((l, k) => { const [a, b] = at[k], n = b - a + 1, page = (j: number) => Math.round((l.pages * j) / n); return i + 1 < a || i + 1 > b ? [] : [isPaper(l) ? `${i + 1 > a ? "go back over" : "solve"} "${l.name}"` : `"${l.name}", pages ${Math.min(l.pages, page(i + 1 - a) + 1)} to ${Math.max(1, page(i + 2 - a))}`]; });
    return `${of} ${i + 1}: ${on.join(" and ") || "practise and revise what came before"}`;
  }) : []));
  return `\nTheir files:
${given.map((l) => `- ${lectureText(l)}. What's on its pages: ${brief(l, given.length)}`).join("\n")}
What each entry is for. It comes from how long and how hard each file is, so go by this list, entry by entry, unless they ask for something else. Move a page or two where the subject changes, but leave no page out:
${entries.join("\n")}${rest.length ? `\nWherever it fits best: ${rest.map((l) => `"${l.name}"`).join(", ")}` : ""}
This plan is for learning these files. The goal is only what they call it: if that could mean something else, go by the files. Take the topics from what's on their pages, in their own words. The search results are only for links that help with a topic: never take topics from them that aren't in the files.
A question paper or an assignment is for solving. Its topic says so, like "Solve T1 Q. Paper" or "Do Assignment 3", and its task says what its questions are about, and to check the answers and go back over what went wrong.
Every topic says what it's about, like "BCNF and 3NF", never just a file and page numbers. Every task names the file, written exactly as it is in the quotes, its pages, and what on them to learn or work through. Say what to look at harder where it's difficult. If an entry has more than fits its time, cover what matters most in it. The note is for them, and they only see days: never write "entry" in it, or in a topic or a task.\n`;
}
// The lectures that aren't where that list puts them, give or take an entry.
export const missed = (given: Lecture[], topics: { topic: string; task: string; exam_id?: string | null }[], base: number, exams?: Exams) => grouped(given, base, topics.length, exams).flatMap((g, i) => {
  const where = whereIs(g.all, exams ? topics.filter((t) => t.exam_id === exams[i].id) : topics);
  return g.at.length ? g.all.filter((_, k) => !where[k].some((n) => n + 2 >= g.at[k][0] && n <= g.at[k][1])) : [];
});
