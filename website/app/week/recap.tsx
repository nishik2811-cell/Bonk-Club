"use client";
import Image from "next/image";
import { useEffect, useRef, useState, useTransition } from "react";
import cloud from "../art/cloud.jpg";
import { openBox } from "../box";
import { openedRecap, shareRecap } from "../together-actions";
import { WeekCard } from "../week-card";
import { minutesText, WEEKDAYS } from "@/lib/days";
import type { Recap, Shown } from "@/lib/recap";

const SHOW = 6000; // ms, like a story
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const place = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

// Last week in a few slides, one thing on each, and at the end the card to share. "start" opens it straight away.
export function RecapStory({ recap: r, card, dates, start, shared }: { recap: Recap; card: Shown; dates: string; start: boolean; shared: boolean }) {
  const [at, go] = useState(-1), [sent, send] = useState<boolean | null>(shared || null), [busy, act] = useTransition(), box = useRef<HTMLDialogElement>(null);
  const best = r.daily.indexOf(Math.max(...r.daily)), more = r.minutes - r.before, [first, second] = r.bonked;
  const slides = [
    r.minutes > 0 && <><small>You focused for</small><h2 className="huge">{minutesText(r.minutes)}</h2><p>{r.before && more ? `${minutesText(Math.abs(more))} ${more > 0 ? "more" : "less"} than the week before.` : `Most of it on ${WEEKDAYS[best]}.`}</p></>,
    r.loose > 0 && <><small>{r.minutes ? "And without a goal" : "You focused for"}</small><h2 className="huge">{minutesText(r.loose)}</h2><p>In sessions that count towards no goal. Only you see this one.</p></>,
    r.topics.length > 0 && <><small>Mostly on</small><h2>{r.topics[0].name}</h2><p>{minutesText(r.topics[0].minutes)}{r.topics.length > 1 && `. Then ${r.topics.slice(1).map((t) => t.name).join(" and ")}`}</p></>,
    r.set > 0 && <><small>Days you finished</small><h2 className="huge">{r.full} of {r.set}</h2><p>{r.streak > 1 ? `A ${r.streak}-day streak by Sunday.` : r.full === r.set ? "Not one missed." : "This week is a fresh start."}</p></>,
    r.of > 1 && r.minutes > 0 && <><small>On the leaderboard</small><h2 className="huge">{place(r.place)}</h2><p>of {r.of}, you and your friends</p></>,
    first && <><small>Most bonked</small><h2>{first.you ? "You" : first.name}</h2><p>Got hit {times(first.n)}.{second && ` ${second.you ? "You" : second.name} ${times(second.n)}.`}{r.gave > 0 && ` You hit ${r.hit.length === 1 ? "one friend" : `${r.hit.length} friends`}.`}</p></>,
  ].filter(Boolean), last = slides.length, on = at >= 0;
  const open = () => { go(0); openedRecap(); };
  const put = () => act(async () => send(await shareRecap()));
  const next = () => (at < last ? go(at + 1) : go(-1)), back = () => go(Math.max(0, at - 1));

  useEffect(() => { if (start) open(); }, []);
  useEffect(() => { if (on && !box.current?.open) openBox(box.current); if (!on && box.current?.open) box.current.close(); }, [on]);
  useEffect(() => { if (at === last) openBox(box.current); }, [at]); // its Next button is gone, and the arrow keys still need the focus
  useEffect(() => {
    if (!on || at >= last || matchMedia("(prefers-reduced-motion: reduce)").matches) return; // the card waits for you
    const t = setTimeout(next, SHOW);
    return () => clearTimeout(t);
  }, [at]);
  return (
    <>
      <div className="recap-row"><button type="button" className="recap" onClick={open}><Image src={cloud} alt="" width={64} height={64} placeholder="blur" /><span><b>Your week, {dates}</b><small>Hours, streak and who got bonked</small></span><span className="tag">Play</span></button>
        {sent ? <small className="quiet" role="status">On your story</small> : <button type="button" className="small" disabled={busy} onClick={put}>{sent === false ? "Didn't work. Try again" : "Add to story"}</button>}</div>
      <dialog ref={box} className="story on-art" onClose={() => go(-1)} onKeyDown={(e) => { if (e.key === "ArrowRight" && at < last) next(); if (e.key === "ArrowLeft") back(); }}>
        {on && <>
          <Image className="art" src={cloud} alt="" fill sizes="(max-width: 520px) 100vw, 460px" placeholder="blur" />
          <button type="button" className="turn left" aria-label="Back" onClick={back} />{at < last && <button type="button" className="turn right" aria-label="Next" onClick={next} />}
          <div className="ticks" aria-hidden="true">{[...slides, null].map((_, i) => <i key={i} className={i < at ? "past" : i === at ? "now" : ""}><b key={at} style={{ animationDuration: at === last ? "0s" : `${SHOW}ms` }} /></i>)}</div>
          <div className="who"><b>Your week</b><small>{dates}</small><button type="button" className="plain" onClick={() => go(-1)}>Close</button></div>
          <div className="what" aria-live="polite" key={at}>{at < last ? slides[at] : <WeekCard week={card} />}</div>
          <div className="mine">{at === last && (sent ? <small role="status">It&apos;s on your story for 24 hours.</small> : <><small>{sent === false ? "That didn't work. You may have shared 10 things today." : "Friends see this card, and only names they know."}</small><button type="button" disabled={busy} onClick={put}>Add to story</button></>)}</div>
        </>}
      </dialog>
    </>
  );
}
