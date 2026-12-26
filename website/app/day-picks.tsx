"use client";
import { useRef } from "react";
import { WEEKDAYS } from "@/lib/days";

// The seven days, each one a tap on or off, and one tap to clear them all. Which of its two names the button has is up to the styles, so it's right after a reset too.
export function DayPicks({ days }: { days: number }) {
  const box = useRef<HTMLDivElement>(null);
  const flip = () => { const all = [...box.current!.querySelectorAll<HTMLInputElement>("input")], on = !all.some((x) => x.checked); all.forEach((x) => { x.checked = on; }); };
  return (
    <div className="day-picks">
      <div className="choices days" ref={box}>{WEEKDAYS.map((d, i) => <label key={d}><input type="checkbox" name="day" value={i} defaultChecked={Boolean(days & (1 << i))} aria-label={d} /><span aria-hidden="true">{d.slice(0, 3)}</span></label>)}</div>
      <button type="button" className="plain" onClick={flip}><span>Clear all</span><span>Pick all</span></button>
    </div>
  );
}
