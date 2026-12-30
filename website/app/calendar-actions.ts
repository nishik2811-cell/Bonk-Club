"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { GoalState } from "./goal-actions";
import * as c from "@/lib/calendar";
import * as list from "@/lib/list";
import { canRead, MOST_PHOTO } from "@/lib/timetable";
import { cleanColor } from "@/lib/named";
import { addDays, dayFor } from "@/lib/days";
import { query } from "@/lib/db";
import { cleanLectures, MOST_LECTURES, type Lecture } from "@/lib/lectures";
import { cleanPlan, examDays, EXAM_WEEKS } from "@/lib/plan";
import * as ai from "@/lib/planner";
import { arm } from "@/lib/remind";
import { me } from "@/lib/session";

async function who() { const p = await me(); if (!p) redirect("/sign-in"); return { id: p.id, today: dayFor(p) }; }
const text = (f: FormData, key: string) => { const v = f.get(key); return typeof v === "string" ? v : ""; };
const idOf = (s: unknown) => (typeof s === "string" && /^\d{1,18}$/.test(s) ? s : "0");
const fresh = () => revalidatePath("/", "layout");
// The boxes of one exam. A form can hold several, so each has its row's number on the end.
const examAt = (f: FormData, i: string, today: string) => c.cleanExam({ subject: text(f, `subject-${i}`), day: text(f, `day-${i}`), at: text(f, `at-${i}`), feel: Number(text(f, `feel-${i}`)), parts: text(f, `parts-${i}`), color: text(f, `color-${i}`) }, today);

export async function saveExam(_: GoalState, f: FormData): Promise<GoalState> {
  const p = await who(), e = examAt(f, "0", p.today), id = text(f, "id-0");
  if (typeof e === "string") return { error: e };
  if (!(await c.saveExam(query, p.id, p.today, id ? idOf(id) : null, e))) return { error: id ? "That exam isn't there any more." : `That's the limit of ${c.MOST_EXAMS} exams.` };
  fresh();
  return { saved: Date.now() };
}
export async function removeExam(id: string) { const p = await who(); await c.removeExam(query, p.id, p.today, idOf(id)); fresh(); }

export async function makeExamPlan(_: GoalState, f: FormData): Promise<GoalState> {
  const p = await who(), rows = f.getAll("row").map(String).filter((r) => /^\d{1,3}$/.test(r)).slice(0, 12);
  if (!ai.aiReady()) return { error: "The planner isn't switched on yet." };
  if (!rows.length) return { error: "Add at least one exam." };
  const exams: { row: string; id: string | null; e: c.ExamInput }[] = [];
  for (const r of rows) {
    const e = examAt(f, r, p.today), id = text(f, `id-${r}`);
    if (typeof e === "string") return { error: e };
    if (e.day <= p.today || e.day > addDays(p.today, EXAM_WEEKS * 7)) return { error: `The ${e.subject} exam has to be after today, and within ${EXAM_WEEKS} weeks.` };
    exams.push({ row: r, id: id ? idOf(id) : null, e });
  }
  const last = exams.map((x) => x.e.day).sort().at(-1)!, span = Math.round((Date.parse(last) - Date.parse(p.today)) / 864e5);
  const d = cleanPlan({ goal: "Study for my exams", level: text(f, "level"), span, days: f.getAll("day").map(Number), minutes: Number(text(f, "hours") || 0) * 60 + Number(text(f, "minutes") || 0) }, p.today);
  if (typeof d === "string") return { error: d };
  if (!examDays(d.days, p.today, last).length) return { error: "None of the days you picked are before your exams." };
  const want = { ...d, exams: true }, made = await ai.askForPlan(query, p.id, want, p.today);
  if (typeof made === "string") return { error: made };
  const lectures: Lecture[] = []; // each stays with the exam it was added to
  for (const x of exams) { const exam = await c.saveExam(query, p.id, p.today, x.id, x.e); lectures.push(...cleanLectures(text(f, `lectures-${x.row}`)).map((l) => ({ ...l, exam: exam || null }))); } // only once the plan is on its way, so trying again can't add them twice
  const all = await ai.examsAhead(query, p.id, p.today);
  after(() => ai.draftPlan(query, made.id, { ...want, lectures: lectures.slice(0, MOST_LECTURES) }, p.today, all));
  fresh();
  redirect(`/planner?plan=${made.id}`);
}

// "warn" is for something that was saved, but not its reminder.
export type TodoState = { error?: string; saved?: number; days?: number; warn?: string } | undefined;
const whenOf = (f: FormData): c.When => ({ until: text(f, "until"), at: text(f, "at"), ends: text(f, "ends"), remind: text(f, "remind"), hidden: f.has("boxes") && !f.has("calendar") }); // "boxes": they were open, so an empty one means no
const weekdays = (f: FormData) => f.getAll("repeat").map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).reduce((mask, n) => mask | (1 << n), 0), NO_DAYS = "Pick the days it comes back on.";
const armed = (id: string) => arm(query, id).then(() => undefined, (e) => { console.error("[remind]", e); return "Saved, but the reminder couldn't be set. Try saving it again."; });
const rearm = (id: string) => after(() => armed(id)); // after a tick or a delete there's nothing to wait for

export async function addTodo(_: TodoState, f: FormData): Promise<TodoState> {
  const p = await who(), days = weekdays(f), when = whenOf(f);
  if (f.has("repeats") && !days) return { error: NO_DAYS };
  const error = await c.addTodo(query, p.id, text(f, "title"), text(f, "day"), p.today, days, when);
  if (error) return { error };
  const warn = await armed(p.id);
  fresh();
  return { saved: Date.now(), days: when.hidden ? 0 : days, warn };
}
// Nothing is saved here: what it finds goes back to the page to be checked.
export async function readList(f: FormData): Promise<c.Row[] | string> {
  const p = await who(), photo = f.get("photo");
  if (!canRead()) return "Reading lists isn't switched on yet.";
  if (photo instanceof File && photo.size > MOST_PHOTO) return "That picture didn't work. Try another one.";
  return list.readList(query, p.id, p.today, text(f, "text"), photo instanceof File ? new Uint8Array(await photo.arrayBuffer()) : undefined);
}
export async function addTodos(rows: c.Row[], calendar: boolean): Promise<{ added: number; there: number; warn?: string } | string> {
  const p = await who(), word = (v: unknown) => (typeof v === "string" ? v : "");
  const made = await c.addTodos(query, p.id, (Array.isArray(rows) ? rows : []).slice(0, list.MOST_ROWS).map((r) => ({ title: word(r?.title), day: word(r?.day) || null, at: word(r?.at) || null, remind: typeof r?.remind === "number" ? r.remind : null })), p.today, calendar === false);
  if (typeof made === "string") return made;
  const warn = await armed(p.id);
  fresh();
  return { ...made, warn };
}
export async function saveTodo(_: TodoState, f: FormData): Promise<TodoState> {
  const p = await who(), repeat = f.has("repeats") ? weekdays(f) : 0;
  if (f.has("repeats") && !repeat) return { error: NO_DAYS };
  const error = await c.saveTodo(query, p.id, p.today, idOf(text(f, "id")), text(f, "title"), text(f, "day"), { ...whenOf(f), repeat, on: text(f, "on") });
  if (error) return { error };
  const warn = await armed(p.id);
  fresh();
  return { saved: Date.now(), warn };
}
export async function tickTodo(id: string, done: boolean, day: string | null) { const p = await who(); await c.tickTodo(query, p.id, p.today, idOf(id), done === true, typeof day === "string" && c.isDate(day) ? day : null); rearm(p.id); fresh(); }
export async function paintTodo(id: string, color: string) { const p = await who(); await c.paintTodo(query, p.id, idOf(id), cleanColor(color, "grey")); fresh(); }
export async function removeTodo(id: string, day: string | null = null, later = false) { const p = await who(); if (day === null || c.isDate(day)) await c.removeTodo(query, p.id, idOf(id), day, later === true); rearm(p.id); fresh(); }
