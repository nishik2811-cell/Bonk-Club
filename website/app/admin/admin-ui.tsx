"use client";
import { startTransition, useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { botGone, botRest, editBot, setBan, setPlans } from "../admin-actions";

const Save = ({ children }: { children: string }) => { const { pending } = useFormStatus(); return <button className="small" disabled={pending}>{pending ? "Saving…" : children}</button>; };
export function Plans({ id, now, usual, most, label }: { id?: string; now: number | null; usual: number; most: number; label: string }) {
  return (
    <form action={setPlans} className="allow">
      {id && <input type="hidden" name="id" value={id} />}
      <label><span>{label}</span><input key={String(now)} name="plans" type="number" inputMode="numeric" min={0} max={most} defaultValue={now ?? ""} placeholder={String(usual)} /></label><Save>Save</Save>
    </form>
  );
}
export function Ban({ id, name, banned }: { id: string; name: string; banned: boolean }) {
  const [asking, ask] = useState(false);
  if (banned) return <form action={setBan}><input type="hidden" name="id" value={id} /><Save>Let them back in</Save></form>;
  if (!asking) return <button className="plain" type="button" onClick={() => ask(true)}>Ban {name}</button>;
  return (
    <form action={setBan} className="sure"><input type="hidden" name="id" value={id} /><input type="hidden" name="on" value="1" />
      <p>Ban {name}? They&apos;re signed out everywhere, can&apos;t sign in with this account, and drop off their friends&apos; lists. Nothing is deleted, and you can undo it.</p>
      <button className="small danger">Ban them</button><button className="plain" type="button" autoFocus onClick={() => ask(false)}>Cancel</button></form>
  );
}

export type BotLike = { id: string; name: string; goal: string; subjects: string[]; much: string; blocks: string[]; hits: boolean; resting: boolean };
type Picks = { when: [string, string][]; much: [string, string][] };
export function BotForm({ bot, when, much }: Picks & { bot?: BotLike }) {
  const [state, act, busy] = useActionState(editBot, undefined);
  return (
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => act(f)); }} key={bot ? undefined : state?.saved} className="bot-form">{/* not action={act}: that empties it when a name is refused */}
      {bot && <input type="hidden" name="id" value={bot.id} />}
      <div className="two"><label><span>Name</span><input name="name" required maxLength={20} defaultValue={bot?.name} placeholder="Tara" /></label><label><span>Works on</span><input name="goal" required maxLength={40} defaultValue={bot?.goal} placeholder="Study" /></label></div>
      <label><span>Subjects, with commas between</span><input name="subjects" required maxLength={300} defaultValue={bot?.subjects.filter((s, i, all) => all.indexOf(s) === i).join(", ")} placeholder="Physics, Maths" /></label>
      <fieldset><legend>When</legend><div className="choices">{when.map(([v, says]) => <label key={v}><input type="checkbox" name="when" value={v} defaultChecked={bot ? bot.blocks.includes(v) : v === "17:35"} /><span>{says}</span></label>)}</div></fieldset>
      <fieldset><legend>How much</legend><div className="choices">{much.map(([v, says]) => <label key={v}><input type="radio" name="much" value={v} defaultChecked={v === (bot?.much ?? "some")} /><span>{says}</span></label>)}</div></fieldset>
      <fieldset><legend>Hits</legend><div className="choices"><label><input type="checkbox" name="hits" defaultChecked={bot?.hits} /><span>Hits friends who slack off</span></label></div></fieldset>
      {state?.error && <p className="problem" role="alert">{state.error}</p>}
      <div className="bot-ways"><button className="small" disabled={busy}>{busy ? "Saving…" : bot ? "Save" : "Add this bot"}</button>{state?.saved && !state.error && !busy && <small role="status">{bot ? "Saved. It shows from their next round." : "Added, with two weeks behind it."}</small>}</div>
    </form>
  );
}
export function BotWays({ bot }: { bot: BotLike }) {
  const [asking, ask] = useState(false);
  if (asking) return (
    <form action={botGone} className="sure"><input type="hidden" name="id" value={bot.id} />
      <p>Remove {bot.name} for good? It leaves everyone&apos;s friends and groups, and its study time goes too. Resting keeps all of that.</p>
      <button className="small danger">Remove {bot.name}</button><button className="plain" type="button" autoFocus onClick={() => ask(false)}>Cancel</button></form>
  );
  return <div className="bot-ways"><form action={botRest}><input type="hidden" name="id" value={bot.id} />{!bot.resting && <input type="hidden" name="on" value="1" />}<Save>{bot.resting ? "Wake up" : "Let it rest"}</Save></form><button className="plain" type="button" onClick={() => ask(true)}>Remove</button></div>;
}
