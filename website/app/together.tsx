"use client";
import { useState, useTransition } from "react";
import { More } from "./more";
import { Face } from "./stories";
import { callFriend, joinFriend, notNow } from "./together-actions";
import type { Around, Company, Together } from "@/lib/together";

const doing = (p: Around) => ({ studying: `${p.left} min left`, paused: "Paused", break: "On a break", ready: "Between rounds" }[p.state]);
export function JoinButton({ id, name, strong }: { id: string; name: string; strong?: boolean }) {
  const [busy, go] = useTransition(), [gone, set] = useState(false);
  if (gone) return <small role="status">They just stopped</small>;
  return <button type="button" className={strong ? undefined : "small"} disabled={busy} aria-label={`Join ${name}`} onClick={() => go(async () => { if (!(await joinFriend(id))) set(true); })}>Join</button>;
}
// Beside the clock on every page: who you're with, and who's asking.
export function Mates({ mates, calls }: { mates: Together; calls: Around[] }) {
  const [busy, go] = useTransition(), [asker] = calls, { people, others } = mates;
  const names = people.map((p) => p.name).concat(others ? [`${others} more`] : []);
  return <>
    {names.length > 0 && <p className="mates"><span className="faces">{people.slice(0, 4).map((p) => <Face key={p.id} name={p.name} picture={p.picture} />)}</span><span>With {new Intl.ListFormat("en").format(names)}</span></p>}
    {asker && <div className="call" role="status"><Face name={asker.name} picture={asker.picture} /><p><b>{asker.name}</b> wants to focus with you<small>{doing(asker)}</small></p>
      <div className="buttons"><JoinButton key={asker.id} id={asker.id} name={asker.name} strong /><button type="button" className="small" disabled={busy} onClick={() => go(() => notNow(asker.id))}>Not now</button></div></div>}
  </>;
}
function Ask({ id, name, asked }: { id: string; name: string; asked: boolean }) {
  const [busy, go] = useTransition();
  return asked ? <small role="status">Asked</small> : <button type="button" className="small" disabled={busy} aria-label={`Ask ${name} to focus with you`} onClick={() => go(() => callFriend(id))}>Ask</button>;
}
// On the Focus page: friends to join, and once your own timer is going, friends to ask along.
export function Friends({ friends, going, mates }: { friends: Company[]; going: boolean; mates: Together }) {
  const here = new Map(mates.people.map((p) => [p.id, p])), shown = friends.filter((f) => f.now || here.has(f.id) || going).sort((a, b) => Number(here.has(b.id)) - Number(here.has(a.id)) || Number(Boolean(b.now)) - Number(Boolean(a.now)));
  return <>
    <h2 className="tag soft">Focus together</h2>
    {shown.length > 0 && <ul className="friends"><More>{shown.map((f) => { const now = here.get(f.id) ?? f.now; return <li key={f.id}><a href={`/u/${f.username}`}><Face name={f.name} picture={f.picture} /><span><b>{f.name}</b><small className={now?.state === "studying" ? "live" : undefined}>{now ? doing(now) : "Not focusing"}</small></span></a>
      {here.has(f.id) ? <small>With you</small> : now ? <JoinButton id={f.id} name={f.name} /> : <Ask id={f.id} name={f.name} asked={f.asked} />}</li>; })}</More></ul>}
    <p className="quiet">{going ? "Whoever joins gets the same timer, and their minutes count for their own goals. Pausing or leaving only stops yours." : "Start a session and you can ask friends along. You'll all be on the same timer."}</p>
  </>;
}
