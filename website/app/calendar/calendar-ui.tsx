"use client";
import { DayPicks } from "../day-picks";
import { LectureBox, LecturesNote, useLectures } from "../planner/lectures";
import { startTransition, useActionState, useEffect, useOptimistic, useState } from "react";
import Link from "../link";
import { addTodo, makeExamPlan, paintTodo, removeExam, removeTodo, saveExam, saveTodo, tickTodo } from "../calendar-actions";
import { Mark } from "../day-list";
import { shortDay } from "../planner/parts";
import type { Exam, Todo } from "@/lib/calendar";
import { daysOf, daysText, EVERY_DAY, isSpan, REMINDERS, timeOf, weekday, WEEKDAYS } from "@/lib/days";
import { COLORS } from "@/lib/named";

const FEELS = [[3, "Hard"], [2, "Okay"], [1, "Easy"]] as const;
const submit = (act: (f: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => act(f)); }; // keeps what was typed if something's wrong

function ExamBoxes({ exam, n, day, children }: { exam?: Exam; n: number; day?: string; children?: React.ReactNode }) {
  return <>
    {exam && <input type="hidden" name={`id-${n}`} value={exam.id} />}
    <label><span>Subject</span><input name={`subject-${n}`} required maxLength={60} defaultValue={exam?.subject} placeholder="Maths" autoComplete="off" /></label>
    <div className="pair"><label><span>Date</span><input name={`day-${n}`} type="date" required defaultValue={exam?.day ?? day} /></label><label><span>Time (optional)</span><input name={`at-${n}`} type="time" defaultValue={exam?.at ?? ""} /></label></div>
    <fieldset><legend>How do you find it?</legend><div className="choices">{FEELS.map(([v, name]) => <label key={v}><input type="radio" name={`feel-${n}`} value={v} defaultChecked={v === (exam?.feel ?? 2)} /><span>{name}</span></label>)}</div></fieldset>
    <label><span>What&apos;s hard about it? (optional)</span><input name={`parts-${n}`} maxLength={160} defaultValue={exam?.parts} placeholder="The topics that trip you up" autoComplete="off" /></label>
    {children}
    <fieldset><legend>Colour in your calendar</legend><div className="choices colors">{COLORS.map((c) => <label key={c} title={c}><input type="radio" name={`color-${n}`} value={c} defaultChecked={c === (exam?.color ?? COLORS[n % 6])} aria-label={c} /><span className={`c-${c}`} /></label>)}</div></fieldset>
  </>;
}
export function ExamForm({ exam, day, onSaved }: { exam?: Exam; day?: string; onSaved?: () => void }) {
  const [state, act, busy] = useActionState(saveExam, undefined);
  useEffect(() => { if (state?.saved) onSaved?.(); }, [state?.saved]);
  return (
    <form className="goal-form" key={exam ? undefined : state?.saved} onSubmit={submit(act)}>
      <ExamBoxes exam={exam} n={0} day={day} />
      {state?.error && <p className="problem" role="alert">{state.error}</p>}
      <button disabled={busy}>{exam ? "Save" : "Add the exam"}</button>
    </form>
  );
}
export function ExamList({ exams }: { exams: (Exam & { when: string })[] }) {
  const [editing, edit] = useState<string>(), [gone, hide] = useOptimistic<string>("");
  return <ul className="goals">{exams.filter((e) => e.id !== gone).map((e) => (
    <li key={e.id}>
      <div className="goal"><div><strong><i className={`tint c-${e.color}`} />{e.subject}</strong><small>{[e.when, shortDay(e.day), e.at, FEELS.find(([v]) => v === e.feel)![1]].filter(Boolean).join(" · ")}</small></div>
        {editing !== e.id && <button type="button" className="plain" onClick={() => edit(e.id)} aria-label={`Change the ${e.subject} exam`}>Change</button>}</div>
      {editing === e.id && <div className="edit"><ExamForm exam={e} onSaved={() => edit(undefined)} /><div className="edit-more"><button type="button" className="plain" onClick={() => edit(undefined)}>Cancel</button><button type="button" className="plain warn" onClick={() => startTransition(async () => { hide(e.id); await removeExam(e.id); })}>Remove</button></div></div>}
    </li>))}</ul>;
}

// Everything the planner needs to know about someone's exams, asked in one go.
export function ExamPlanForm({ exams, start }: { exams: Exam[]; start?: { level?: string; days?: number; minutes?: number } }) {
  const [state, act, busy] = useActionState(makeExamPlan, undefined), [rows, set] = useState<{ n: number; exam?: Exam }[]>(exams.length ? exams.map((exam, n) => ({ n, exam })) : [{ n: 0 }]);
  const files = useLectures("exams", (n) => n.length && set((now) => n.map((n) => ({ n, exam: now.find((r) => r.n === n)?.exam })))), minutes = start?.minutes || undefined, days = start?.days ?? EVERY_DAY;
  return (
    <form className="goal-form" data-lectures="exams" onSubmit={submit(act)}>
      <label><span>What are you studying?</span><input name="level" maxLength={200} defaultValue={start?.level} placeholder="BTech CSE, 3rd semester" autoComplete="off" /></label>
      {rows.map(({ n, exam }, i) => (
        <section className="exam" key={n} aria-label={`Exam ${i + 1}`}>
          <input type="hidden" name="row" value={n} />
          <div className="exam-top"><b>Exam {i + 1}</b>{rows.length > 1 && <button type="button" className="plain" disabled={files.busy} onClick={() => { files.forget(n); set(rows.filter((r) => r.n !== n)); if (exam) startTransition(() => removeExam(exam.id)); }}>Remove</button>}</div>
          <ExamBoxes exam={exam} n={n}><LectureBox files={files} row={n} /></ExamBoxes>
        </section>))}
      {rows.length < 12 && <button type="button" className="small" onClick={() => set([...rows, { n: Math.max(...rows.map((r) => r.n)) + 1 }])}>Add another exam</button>}
      <LecturesNote />
      <fieldset><legend>The most time you have in a day (optional)</legend><div className="length">
        <label><input name="hours" type="number" inputMode="numeric" min={0} max={16} defaultValue={minutes && Math.floor(minutes / 60)} /><span>hours</span></label>
        <label><input name="minutes" type="number" inputMode="numeric" min={0} max={59} defaultValue={minutes && minutes % 60} /><span>minutes</span></label></div><small>Leave it empty and the planner tells you how long to study each day.</small></fieldset>
      <fieldset><legend>Which days can you study?</legend><DayPicks days={days} /></fieldset>
      <small>What you type goes to a search service and an AI, so leave out names and anything private.</small>
      {state?.error && <p className="problem" role="alert">{state.error}</p>}
      <button disabled={busy || files.reading}>{busy ? "Starting…" : "Plan my exams"}</button>
    </form>
  );
}

// The weekdays something comes back on.
const Weekly = ({ days }: { days: number }) => <fieldset className="every"><legend>Every week on</legend><input type="hidden" name="repeats" value="1" /><div className="choices days">{WEEKDAYS.map((d, i) => <label key={d}><input type="checkbox" name="repeat" value={i} defaultChecked={Boolean(days & (1 << i))} aria-label={d} /><span aria-hidden="true">{d.slice(0, 3)}</span></label>)}</div></fieldset>;
// When it is, all of it up to them. A weekly one has weekdays instead of dates.
function WhenBoxes({ todo, weekly, from }: { todo?: Todo; weekly?: boolean; from?: boolean }) {
  return <>
    {!weekly && <div className={from ? "pair" : undefined}>{from && <label><span>Date</span><input name="day" type="date" defaultValue={(todo && isSpan(todo) ? todo.from : todo?.day) ?? ""} /></label>}<label><span>Last day</span><input name="until" type="date" defaultValue={todo && isSpan(todo) ? todo.until! : ""} /></label></div>}
    <div className="pair"><label><span>Start time</span><input name="at" type="time" defaultValue={todo?.at ?? ""} /></label>
      <label><span>End time</span><input name="ends" type="time" defaultValue={todo?.ends ?? ""} /></label>
      <label><span>Reminder</span><select name="remind" defaultValue={todo?.remind ?? ""}><option value="">None</option>{REMINDERS.map(([m, name]) => <option key={m} value={m}>{name}</option>)}</select></label></div>
    <input type="hidden" name="boxes" value="1" /><label className="check"><input type="checkbox" name="calendar" defaultChecked={!todo?.hidden} />Show it on my calendar</label>
    <small>Leave empty whatever you don&apos;t need. Reminders show in your bell, and on devices with notifications <Link href="/profile#notifications">turned on</Link>.</small>
  </>;
}
function TodoEdit({ todo, today, onDone, onDelete }: { todo: Todo; today: string; onDone: () => void; onDelete: () => void }) {
  const was = todo.days > 0 && !isSpan(todo), [state, act, busy] = useActionState(saveTodo, undefined), [repeat, set] = useState(was);
  useEffect(() => { if (state?.saved && !state.warn) onDone(); }, [state?.saved]);
  return (
    <form className="goal-form todo-edit" onSubmit={submit(act)}>
      <input type="hidden" name="id" value={todo.id} /><input type="hidden" name="on" value={todo.day ?? ""} />
      <label><span>Name</span><input name="title" required maxLength={120} defaultValue={todo.title} autoComplete="off" autoFocus /></label>
      <label className="check"><input type="checkbox" checked={repeat} onChange={() => set(!repeat)} />Repeat every week</label>
      {repeat && <Weekly days={was ? todo.days : 1 << weekday(todo.day ?? today)} />}
      {was && todo.from! < todo.day! && <small>If you change when it repeats, the days before {shortDay(todo.day!)} stay as they were.</small>}
      <WhenBoxes todo={todo} weekly={repeat} from />
      {(state?.error || state?.warn) && <p className="problem" role="alert">{state.error ?? state.warn}</p>}
      <div className="bot-ways"><button disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className="plain" onClick={onDone}>{state?.saved ? "Close" : "Cancel"}</button>{todo.days > 0 && <button type="button" className="plain" onClick={onDelete}>Delete some or all days</button>}</div>
    </form>
  );
}

// "day" is the one it's listed under, so its date is only said when that isn't clear already.
function TodoRow({ todo, today, day }: { todo: Todo; today: string; day?: string }) {
  const [done, show] = useOptimistic(todo.done), [color, paint] = useOptimistic(todo.color), [gone, hide] = useOptimistic(false), [problem, setProblem] = useState(false), [open, set] = useState<"edit" | "delete">();
  const late = !done && !todo.days && todo.day !== null && todo.day < today && todo.day !== day;
  const drop = (what: () => Promise<void>) => startTransition(async () => { hide(true); setProblem(!(await what().then(() => true, () => false))); });
  const when = [late ? `Was for ${shortDay(todo.day!)}` : todo.days ? daysOf(todo) : todo.day && todo.day !== (day ?? today) && shortDay(todo.day), timeOf(todo), todo.remind !== null && `Reminder ${REMINDERS.find(([m]) => m === todo.remind)?.[1].toLowerCase()}`].filter(Boolean).join(" · ");
  if (gone) return null; // at once, and back by itself if it couldn't be deleted
  return (
    <li className={done ? "done" : undefined}>
      <div className="tick-row"><button type="button" className="row" role="checkbox" aria-checked={done} data-cursor={done ? "UNDO" : "TICK IT OFF"} onClick={() => startTransition(async () => { show(!done); setProblem(!(await tickTodo(todo.id, !done, todo.day).then(() => true, () => false))); })}><Mark done={done} /><span>{todo.title}{when && <small className={late ? "warn" : undefined}>{when}</small>}</span></button>
        <span className="todo-more">{!done && <button type="button" className="plain" aria-label={`Colour of ${todo.title}: ${color}. Press for the next one`} data-cursor="NEXT COLOUR" onClick={() => startTransition(async () => { const next = COLORS[(COLORS.indexOf(color) + 1) % COLORS.length]; paint(next); setProblem(!(await paintTodo(todo.id, next).then(() => true, () => false))); })}><i className={`tint c-${color}`} /></button>}
          <button type="button" className="plain" aria-label={`Edit ${todo.title}`} aria-expanded={open === "edit"} onClick={() => set(open === "edit" ? undefined : "edit")}>Edit</button>
          <button type="button" className="plain" aria-label={`Delete ${todo.title}`} aria-expanded={todo.days ? open === "delete" : undefined} onClick={() => (todo.days ? set(open === "delete" ? undefined : "delete") : drop(() => removeTodo(todo.id)))}>Delete</button></span></div>
      {open === "edit" && <TodoEdit todo={todo} today={today} onDone={() => set(undefined)} onDelete={() => set("delete")} />}
      {open === "delete" && <div className="sure"><p>{isSpan(todo) ? "It's on more than one day. Delete which ones?" : "It comes back every week. Delete which ones?"}</p>
        <button type="button" className="small" autoFocus onClick={() => drop(() => removeTodo(todo.id, todo.day))}>Only {shortDay(todo.day!)}</button><button type="button" className="small" onClick={() => drop(() => removeTodo(todo.id, todo.day, true))}>{shortDay(todo.day!)} and all after it</button><button type="button" className="small danger" onClick={() => drop(() => removeTodo(todo.id))}>All of them, past ones too</button><button type="button" className="plain" onClick={() => set(undefined)}>Keep it</button></div>}
      {problem && <p className="problem" role="alert">That didn&apos;t save. Check your connection and try again.</p>}
    </li>
  );
}
export const TodoList = ({ todos, today, day }: { todos: Todo[]; today: string; day?: string }) => todos.length > 0 && <ul className="day">{todos.map((t) => <TodoRow key={`${t.id} ${t.day}`} todo={t} today={today} day={day} />)}</ul>;
// "day" is the one new things go on, or "" for no date. "quick" is one line, with the buttons once something's typed.
export function Todos({ todos, today, day, quick }: { todos: Todo[]; today: string; day?: string; quick?: string }) {
  const [state, act, busy] = useActionState(addTodo, undefined), [repeat, set] = useState(false), [more, setMore] = useState(false), on = weekday(day || today);
  useEffect(() => { if (state?.saved) { set(false); setMore(false); } }, [state?.saved]);
  return <>
    <TodoList todos={todos} today={today} day={day} />
    <form className={quick ? "todo-add quick" : "todo-add"} key={state?.saved} onSubmit={submit(act)}>
      <label><span className="sr">Something to do</span><input name="title" required maxLength={120} placeholder={quick ?? "Submit the lab file"} autoComplete="off" autoFocus={Boolean(state?.saved)} /></label>
      {day !== undefined ? <input type="hidden" name="day" value={day} /> : <label><span className="sr">Date (optional)</span><input name="day" type="date" /></label>}
      <button type="button" className="plain" aria-expanded={repeat} onClick={() => set(!repeat)}>{repeat ? "Just once" : "Repeat"}</button>
      {day !== "" && <button type="button" className="plain" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "No time" : "Time, more days"}</button>}
      <button className="small" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
      {repeat && <Weekly days={1 << on} />}
      {more && <div className="goal-form todo-edit"><WhenBoxes weekly={repeat} /></div>}
      {state?.error && <p className="problem" role="alert">{state.error}</p>}
      {state?.warn && <p className="problem" role="alert">Saved, but the reminder couldn&apos;t be set. Press Edit and save it again.</p>}
      {Boolean(state?.days) && !repeat && <p className="added" role="status">Added to your calendar: {state!.days === 127 ? "every day" : `every week on ${daysText(state!.days!)}`}.</p>}
    </form>
  </>;
}
