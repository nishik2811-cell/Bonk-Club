"use client";
import Link from "@/app/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { dropDraft, dropTopic, giveRoom, makePlan, mergePlans, stopPlan, talk, tickTopic, usePlan } from "../plan-actions";
import { DayPicks } from "../day-picks";
import { SeesField } from "../sees";
import { LectureBox, useLectures } from "./lectures";
import { Drop, Mark } from "../day-list";
import { Linked } from "./linked";
import { shortDay } from "./parts";
import { EVERY_DAY, minutesText } from "@/lib/days";
import type { Lecture } from "@/lib/lectures";
import type { Said } from "@/lib/plan-chat";

export type Start = { goal: string; level?: string; span: number; days?: number; minutes?: number };
export function PlanForm({ start }: { start?: Start }) {
  const files = useLectures("plan"), [state, act, busy] = useActionState(makePlan, undefined), minutes = start?.minutes || undefined, days = start?.days ?? EVERY_DAY, span = start?.span ?? 28, inDays = span % 7 > 0 && span < 60, [few, setFew] = useState(span < 7);
  return (
    <form className="goal-form" data-lectures="plan" onInput={(e) => { const f = new FormData(e.currentTarget); setFew(f.get("unit") === "days" && Number(f.get("long")) < 7); }} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => act(f)); }}>
      <label><span>What do you want to get done?</span><input name="goal" required minLength={3} maxLength={1000} defaultValue={start?.goal} placeholder="Finals in physics, a month of gym, or a link to a course" autoComplete="off" /></label>
      <label><span>Where are you now? (optional)</span><input name="level" maxLength={1000} defaultValue={start?.level} placeholder="Halfway through the book, or a complete beginner" autoComplete="off" /></label>
      <LectureBox files={files} />
      <fieldset><legend>How long do you have?</legend><div className="length"><input name="long" type="number" inputMode="numeric" required min={1} max={366} defaultValue={inDays ? span : Math.min(52, Math.ceil(span / 7))} aria-label="How long" /><select name="unit" aria-label="Days, weeks or months" defaultValue={inDays ? "days" : "weeks"}><option>days</option><option>weeks</option><option>months</option></select></div><small>{few ? "You'll work on it on every one of them, in a few short sittings." : "Only a day or two left? That works too: each day gets a few short sittings."}</small></fieldset>
      <fieldset><legend>The most time you have in a day (optional)</legend><div className="length">
        <label><input name="hours" type="number" inputMode="numeric" min={0} max={16} defaultValue={minutes && Math.floor(minutes / 60)} /><span>hours</span></label>
        <label><input name="minutes" type="number" inputMode="numeric" min={0} max={59} defaultValue={minutes && minutes % 60} /><span>minutes</span></label></div><small>Leave it empty and the planner tells you how long to spend. Either way, free days get more than days full of classes.</small></fieldset>
      <fieldset hidden={few}><legend>Which days?</legend><DayPicks days={days} /></fieldset>
      <small>What you type goes to a search service and an AI, so leave out names and anything private.</small>
      {state?.error && <p className="problem" role="alert">{state.error}</p>}
      <button type="submit" disabled={busy || files.reading}>{busy ? "Starting…" : "Research and write my plan"}</button>
    </form>
  );
}
// Looks again every few seconds until the plan is there.
export function Waiting({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => router.refresh(), 3000); return () => clearInterval(t); }, []);
  return <div className="writing" role="status"><i aria-hidden="true" />{children}</div>;
}
// Tell the planner what to change. "first" is what it says before anything has been said.
export function Chat({ plan, first, said, busy, hint, had, others }: { others: { id: string; goal: string }[]; had: string[]; plan: string; first: string; said: Said[]; busy: boolean; hint: string }) {
  const [state, act, sending] = useActionState(talk, undefined), [all, add] = useOptimistic(said, (now, text: string) => [...now, { mine: true, text }]), [typed, type] = useState("");
  const sent = useRef<{ text: string; list: Lecture[] }>(undefined), files = useLectures("chat", undefined, had), ready = !(busy || sending) && !files.reading && Boolean(typed.trim() || files.list.length);
  const log = useRef<HTMLDivElement>(null), router = useRouter(), thinking = busy || sending, lost = !thinking && said.at(-1)?.mine;
  useEffect(() => { if (!busy) return; const t = setInterval(() => router.refresh(), 2000); return () => clearInterval(t); }, [busy]);
  useEffect(() => { log.current!.scrollTop = log.current!.scrollHeight; }, [all.length, thinking]);
  // The box empties at once. If it didn't go through, what they typed comes back.
  useEffect(() => { const was = sent.current; if (state?.error && was) { type((now) => now || was.text); files.put(was.list); } }, [state]);
  const send = () => { if (!ready) return; const f = new FormData(); f.set("plan", plan); f.set("text", typed); f.set("lectures", JSON.stringify(files.list)); sent.current = { text: typed, list: files.list }; type(""); files.put([]); startTransition(() => { add(typed.trim() || "Add these to my plan."); act(f); }); };
  return (
    <section className="chat">
      <div className="said" role="log" aria-label="Chat with the planner" tabIndex={0} ref={log}>
        <p>{first}</p>
        {all.map((s, i) => <p key={i} className={s.mine ? "mine" : undefined}><span className="sr">{s.mine ? "You: " : "Planner: "}</span>{s.mine ? s.text : <Linked text={s.text} plans={others} />}</p>)}
        {thinking && <div className="writing" role="status"><i aria-hidden="true" />{all.at(-1)?.mine ? "Reading that…" : "Changing your plan… It can take a minute or two, and you can leave this page."}</div>}
        {lost && <p>That took too long. Send it again.</p>}
      </div>
      {files.chosen}{files.classes}
      <form data-lectures="chat" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {files.button("+")}{files.classroom("Classroom")}
        <textarea name="text" rows={1} maxLength={2000} aria-label="Tell the planner what to change" placeholder={hint} value={typed} onChange={(e) => type(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        <button disabled={!ready}>Send</button>
      </form>
      {files.problem && <p className="problem" role="alert">{files.problem}</p>}
      {state?.error && !sending && <p className="problem" role="alert">{state.error}</p>}
    </section>
  );
}
// The plans that go on beside this one, each a tap away, and the way to make two of them one.
export type Beside = { id: string; goal: string; about: string; can: boolean };
export function OtherPlans({ plan, goal, all, wait }: { plan: string; goal: string; all: Beside[]; wait: boolean }) {
  const [asking, ask] = useState<string>(), [problem, say] = useState<string>(), [busy, go] = useTransition();
  if (!all.length) return null;
  return (
    <section className="beside">
      <h2 className="tag soft">{all.length === 1 ? "Your other plan" : "Your other plans"}</h2>
      <ul className="plans">{all.map((o) => <li key={o.id}><Link href={`/planner?plan=${o.id}`}><b>{o.goal}</b><small>{o.about}</small></Link>
        {o.can && asking !== o.id && <button type="button" className="plain" disabled={wait || busy} onClick={() => { say(undefined); ask(o.id); }}>Merge<span className="sr">: {o.goal}</span></button>}
        {asking === o.id && <div className="sure"><p>Make “{o.goal}” and “{goal}” one plan? Everything still to do in both is shared out again, with both plans&apos; files and time. What you&apos;ve done stays.</p><button type="button" className="small" disabled={busy || wait} onClick={() => go(async () => { say(await mergePlans(plan, o.id)); })}>{busy ? "Merging…" : "Merge them"}</button><button type="button" className="plain" autoFocus onClick={() => ask(undefined)}>Keep both</button></div>}
      </li>)}</ul>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </section>
  );
}
export function Accept({ wait, start, today, newDay }: { wait: boolean; start: string; today: string; newDay: string }) {
  const [state, act, busy] = useActionState(usePlan, undefined);
  return (
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => act(f)); }} className="goal-form">
      <label><span>First day</span><input key={start} name="start" type="date" required min={today} defaultValue={start} /><small>It begins at {newDay} that day, when your new day starts.</small></label>
      <SeesField />
      {state?.error && <p className="problem" role="alert">{state.error}</p>}
      <button disabled={busy || wait}>{busy ? "Starting…" : wait ? "Changing it first…" : "Use this plan"}</button>
      <button type="button" className="plain" onClick={() => startTransition(() => dropDraft())}>Throw it away</button>
    </form>
  );
}
export function Choose({ plan, most, minutes, ends_on, topics, over, exams }: { plan: string; exams: boolean; most: number; minutes: number | null; ends_on: string | null; topics: number; over: number }) {
  const [busy, go] = useTransition(), pick = (how: "time" | "date" | "topics") => () => go(() => giveRoom(plan, how));
  return (
    <section className="choose">
      <p><b>What&apos;s left doesn&apos;t fit any more.</b> You&apos;ve missed more than your {minutesText(most)} a day can catch up on. What should give?</p>
      {ends_on && <button type="button" disabled={busy} onClick={pick("date")}>Finish later, on {shortDay(ends_on)}</button>}
      {minutes && <button type="button" disabled={busy} className="small" onClick={pick("time")}>Up to {minutesText(minutes)} a day</button>}
      {topics > 0 && <button type="button" disabled={busy} className="small" onClick={pick("topics")}>{exams ? "Fit the topics to the days left" : `Fewer topics: ${topics} instead of ${over}`}</button>}
      <small>Today&apos;s time stays as it is.</small>
    </section>
  );
}
export function TakeIn({ plan, exams }: { plan: string; exams: string }) {
  const [busy, go] = useTransition();
  return <section className="choose"><p><b>{exams} {exams.includes(" and ") ? "aren't" : "isn't"} in this plan yet.</b> The days left can be shared out again to make room. What you&apos;ve done stays.</p><button type="button" disabled={busy} onClick={() => go(() => giveRoom(plan, "topics"))}>Work it in</button></section>;
}
export const DropTopic = ({ plan, n, name }: { plan: string; n: number; name: string }) => <Drop name={name} drop={() => dropTopic(plan, n)} />;
// The box beside a topic, or beside a plan for its whole day. "timed" is one the timer already finished, which can't be undone here.
export function Tick({ plan, n, name, done, timed }: { plan: string; n: number | number[]; name: string; done: boolean; timed: boolean }) {
  const [on, show] = useOptimistic(done), [problem, say] = useState(false), full = on || timed;
  return <span className={full ? "tick done" : "tick"}><button type="button" className="row" role="checkbox" aria-checked={full} aria-label={name} disabled={timed && !done} data-cursor={full ? "UNDO" : "TICK IT OFF"} onClick={() => startTransition(async () => { show(!on); say(!(await tickTopic(plan, n, !on).then(() => true, () => false))); })}><Mark done={full} /></button>{problem && <small className="warn" role="alert">Didn&apos;t save</small>}</span>;
}
// Two ways in: around exam dates, or for anything else.
export function Ways({ exams, other, first }: { exams: React.ReactNode; other: React.ReactNode; first: "exams" | "other" }) {
  const [way, set] = useState(first);
  return <>
    <fieldset className="ways"><legend>What&apos;s it for?</legend><div className="choices">{([["exams", "My exams"], ["other", "Something else"]] as const).map(([v, name]) => <label key={v}><input type="radio" name="way" checked={way === v} onChange={() => set(v)} /><span>{name}</span></label>)}</div></fieldset>
    <div hidden={way !== "exams"}>{exams}</div><div hidden={way !== "other"}>{other}</div>
  </>;
}
// Asks first. A draft hasn't put anything in their days yet.
export function RemovePlan({ id, goal, draft, short }: { id: string; goal: string; draft?: boolean; short?: boolean }) {
  const [asking, ask] = useState(false), [busy, go] = useTransition();
  return asking ? <div className="sure"><p>Remove “{goal}”? {draft ? "You haven't started it, so nothing else changes." : "Its days leave your calendar. Your focus time and streak stay, and today still counts."}</p><button type="button" className="small danger" disabled={busy} onClick={() => go(() => (draft ? dropDraft() : stopPlan(id)))}>Remove it</button><button type="button" className="plain" autoFocus onClick={() => ask(false)}>Keep it</button></div>
    : <button type="button" className="plain" onClick={() => ask(true)}>{short ? "Remove" : "Remove this plan"}<span className="sr">: {goal}</span></button>;
}
