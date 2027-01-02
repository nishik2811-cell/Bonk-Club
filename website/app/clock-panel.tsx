"use client";
import Link from "@/app/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useTransition } from "react";
import { FanClock, leftOf, type Run } from "./fan-clock";
import { control } from "./study-actions";
import { Mates } from "./together";
import { minutesText } from "@/lib/days";
import { APP } from "@/lib/site";
import { ROUNDS, timerKey, type Timer } from "@/lib/timer";
import type { Around, Together } from "@/lib/together";

// Two soft notes when a round is done. A brighter call, twice, when the break is over, since they may have walked off.
const DONE = [[523, 0], [784, 0.22]], BACK = [0, 1].flatMap((again) => [[659, again], [880, again + 0.16], [1175, again + 0.32]]);
let audio: AudioContext | undefined;
function chime(up: boolean) {
  try {
    audio ??= new AudioContext();
    for (const [f, at] of up ? DONE : BACK) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
      if (!up) o.type = "triangle";
      o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(up ? 0.18 : 0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + (up ? 1.1 : 0.7));
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 1.2);
    }
  } catch { /* no sound is fine */ }
}

export function ClockPanel({ timer, now, signedIn, notch, calls, mates, ends, focused = 0 }: { timer: Timer | null; now: number; signedIn: boolean; notch: boolean; calls: Around[]; mates?: Together; ends?: string; focused?: number }) {
  const router = useRouter(), here = usePathname(), [busy, go] = useTransition();
  const run = useMemo<Run | null>(() => (timer ? { state: timer.state, endsAt: timer.endsAt, length: timer.length, ahead: now - Date.now() } : null), [timer, now]);

  useEffect(() => { // when a round or break runs out, ask the server where we are now
    if (!run || (run.state !== "studying" && run.state !== "break")) return;
    const t = setTimeout(() => { chime(run.state === "studying"); router.refresh(); }, Math.min(2 ** 31 - 1, leftOf(run) + 400));
    return () => clearTimeout(t);
  }, [run, router]);
  useEffect(() => { // changes made elsewhere, on a phone or in the notch, show up on coming back and every so often
    if (!signedIn) return;
    const look = () => { if (document.visibilityState === "visible") router.refresh(); };
    const every = setInterval(look, 30_000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(every); document.removeEventListener("visibilitychange", look); };
  }, [signedIn, router]);
  const key = timerKey(timer);
  const seen = useRef(key); seen.current = key;
  useEffect(() => { // with the notch connected, look more often, but only at the timer, and let the notch know the site is open
    if (!notch) return;
    let n = 0;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await fetch(n++ % 4 ? "/api/timer" : "/api/timer?here").catch(() => null);
      if (r?.ok && (await r.json()).key !== seen.current) router.refresh();
    };
    const back = () => { n = 0; look(); }, every = setInterval(look, 5_000);
    look();
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(every); document.removeEventListener("visibilitychange", back); };
  }, [notch, router]);
  useEffect(() => { // the time left shows in the browser tab too
    if (!run || run.state === "ready") return;
    const show = () => { const s = Math.ceil(leftOf(run) / 1000); document.title = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} ${{ studying: timer?.study === false && timer.subject ? timer.subject : "focusing", paused: "paused", break: "break" }[run.state as "studying"]}`; };
    show();
    const t = setInterval(show, 1000);
    return () => { clearInterval(t); document.title = APP; };
  }, [run]);

  const press = (what: Parameters<typeof control>[0]) => go(() => control(what));
  const says = timer && { studying: `${timer.subject || "Focusing"} · round ${timer.round} of ${ROUNDS}`, paused: `Paused · round ${timer.round} of ${ROUNDS}`, break: timer.round === ROUNDS ? "Long break" : "Break", ready: `Round ${timer.round} done` }[timer.state], lead = mates?.ahead;
  return (
    <aside className="panel clock-panel" data-cursor="EVERY SECOND COUNTS">
      <Link className="tag" href="/">{APP}</Link>
      <FanClock run={run} />
      {signedIn && (
        <div className="run" aria-live="polite">
          {timer ? <p className="tag">{lead && timer.state !== "paused" ? `${lead.name ?? "Someone"} started round ${lead.round}` : says}</p> : here === "/study" ? <button form="start">Start focusing</button> : <Link className="button" href="/study">Start focusing</Link>}
          {timer && <div className="buttons">
            {timer.state === "studying" && <button disabled={busy} onClick={() => press("pause")}>Pause</button>}
            {timer.state === "paused" && <button disabled={busy} onClick={() => press("resume")}>Carry on</button>}
            {(timer.state === "studying" || timer.state === "paused") && <button className="small" disabled={busy} onClick={() => press("end")}>End</button>}
            {(timer.state === "break" || timer.state === "ready") && <><button disabled={busy} onClick={() => press("next")}>{lead ? `Join, ${lead.left} min left` : timer.state === "break" ? "Skip break" : `Start round ${timer.next}`}</button>{!lead && <button className="small" disabled={busy} onClick={() => press("new")}>New session</button>}<button className="small" disabled={busy} onClick={() => press("stop")}>I'm done</button></>}
          </div>}
          {mates && <Mates mates={mates} calls={calls} />}
          <Link className="ends" href="/study"><b>{minutesText(focused)}</b> focused today</Link>
          {!timer && ends !== undefined && <Link className="ends" href="/profile#day-ends">Today ends at {ends}</Link>}
        </div>
      )}
    </aside>
  );
}
