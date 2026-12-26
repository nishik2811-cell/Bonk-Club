"use client";
import { useActionState, useState, useTransition } from "react";
import { Drop } from "../day-list";
import { addTime, removeRound, renameRound, saveLengths, startRound } from "../study-actions";
import { minutesText } from "@/lib/days";
import type { Lengths } from "@/lib/timer";

type Goal = { id: string; title: string };
export type Offer = { name: string; goal: string }; // something from their plans, goals or to-dos. "" for no goal
export function Round({ id, name, at, minutes, goal, goals }: { id: string; name: string; at: string; minutes: string; goal: string; goals: Goal[] }) {
  const [open, setOpen] = useState(false), [failed, fail] = useState(false), [busy, go] = useTransition();
  const save = (f: FormData) => { const to = String(f.get("name")).trim(), on = String(f.get("goal") ?? goal); if (!to || (to === name && on === goal)) return setOpen(false); go(async () => { const ok = await renameRound(id, to, on === goal ? undefined : on).catch(() => false); fail(!ok); if (ok) setOpen(false); }); };
  if (open) return (
    <li><form className="rename" onSubmit={(e) => { e.preventDefault(); save(new FormData(e.currentTarget)); }} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <input name="name" aria-label={`New name for ${name}, ${at}`} defaultValue={name} maxLength={80} required autoFocus onFocus={(e) => e.target.select()} autoComplete="off" />
      {goals.length > 0 && <select name="goal" aria-label="Counts towards" defaultValue={goal}>{goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}<option value="">No goal</option></select>}
      <button className="small strong" disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className="plain" onClick={() => setOpen(false)}>Cancel</button>
      {failed && <small role="alert">That didn't work. Try again.</small>}
    </form></li>
  );
  return <li><span>{name}</span><small>{at}</small><b>{minutes}</b><button type="button" className="plain drop" aria-label={`Rename ${name}, ${at}`} onClick={() => { fail(false); setOpen(true); }}>Rename</button><Drop name={`${name}, ${at}`} drop={() => removeRound(id)} /></li>;
}
// Anything at all: typed, picked from what they have to do, or left empty. Picking something also picks its goal.
export function StartForm({ goals, others, offers, minutes, hint }: { goals: Goal[]; others: Goal[]; offers: Offer[]; minutes: number; hint?: string }) {
  const [state, act, busy] = useActionState(startRound, undefined), [goal, pick] = useState(goals[0]?.id ?? ""), extra = others.find((g) => g.id === goal);
  const chips = [...goals, ...(extra ? [extra] : []), { id: "", title: "No goal" }, ...(goals.length ? [] : [{ id: "new", title: "A new daily goal" }])];
  return (
    <form action={act} id="start">
      <input type="hidden" name="new" value="1" />
      <label><span>What are you focusing on? (optional)</span><input name="subject" maxLength={80} required={goal === "new"} placeholder={hint ?? "Physics, editing, the gym…"} list="offers" autoComplete="off" onChange={(e) => { const o = offers.find((o) => o.name === e.target.value); if (o) pick(o.goal); }} /></label>
      <datalist id="offers">{offers.map((o) => <option key={o.name} value={o.name} />)}</datalist>
      <fieldset><legend>Counts towards</legend><div className="choices">{chips.map((g) => <label key={g.id}><input type="radio" name="goal" value={g.id} checked={goal === g.id} onChange={() => pick(g.id)} /><span>{g.title}</span></label>)}</div>
        {!goal && <small>Only you see what it is, and it stays off the leaderboard.</small>}</fieldset>
      {goal === "new" && <><div className="length"><label><input name="hours" type="number" inputMode="decimal" min={0.5} max={16} step={0.5} required defaultValue={2} /><span>hours a day</span></label></div><small>Your friends can see it. Change it any time on Goals.</small></>}
      {state?.error && <p className="problem" role="alert">{state.error}</p>}
      <button disabled={busy}>{busy ? "Starting…" : `Start ${minutes} minutes`}</button>
    </form>
  );
}
// Forgot the timer: what it was and for how long.
export function AddForm({ goals }: { goals: Goal[] }) {
  const [said, say] = useState<Awaited<ReturnType<typeof addTime>>>(), [goal, pick] = useState(""), [busy, go] = useTransition();
  return (
    <form onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget, f = new FormData(form); go(async () => { const r = await addTime(f).catch(() => ({ error: "That didn't save. Check your connection and try again." })); say(r); if (!("error" in r)) form.reset(); }); }}>
      <label><span>What did you do? (optional)</span><input name="subject" maxLength={80} placeholder="Gym, physics, guitar…" autoComplete="off" /></label>
      <fieldset><legend>How long?</legend><div className="length"><label><input name="hours" type="number" inputMode="decimal" min={0} max={16} step="any" placeholder="1" /><span>hours</span></label><label><input name="minutes" type="number" inputMode="numeric" min={0} max={960} placeholder="30" /><span>minutes</span></label></div></fieldset>
      {goals.length > 0 && <fieldset><legend>Counts towards</legend><div className="choices">{[...goals, { id: "", title: "No goal" }].map((g) => <label key={g.id}><input type="radio" name="goal" value={g.id} checked={goal === g.id} onChange={() => pick(g.id)} /><span>{g.title}</span></label>)}</div></fieldset>}
      <small>{goal ? "It counts for today. Friends can see it was added by hand." : "It goes in today's sessions. Only you see it, and it stays off the leaderboard."}</small>
      {said?.error ? <p className="problem" role="alert">{said.error}</p> : said?.added ? <p role="status">Added {minutesText(said.added)}.</p> : null}
      <button disabled={busy}>{busy ? "Adding…" : "Add the time"}</button>
    </form>
  );
}
export function LengthsForm({ lengths }: { lengths: Lengths }) {
  const [state, act, busy] = useActionState(saveLengths, undefined);
  const field = (name: keyof Lengths, label: string, max: number) => <label><span>{label}</span><input name={name} type="number" inputMode="numeric" min={1} max={max} required defaultValue={lengths[name]} /></label>;
  return (
    <form action={act}>
      <div className="three">{field("focus", "Study", 120)}{field("rest", "Break", 60)}{field("long", "Long break", 90)}</div>
      <small>In minutes. A round that's already going keeps its length.</small>
      {state?.error ? <p className="problem" role="alert">{state.error}</p> : state?.saved ? <p role="status">Saved.</p> : null}
      <button disabled={busy}>Save</button>
    </form>
  );
}
