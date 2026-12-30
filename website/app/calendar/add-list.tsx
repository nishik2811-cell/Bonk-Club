"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addTodos, readList } from "../calendar-actions";
import Link from "../link";
import { shrink } from "../shrink";
import type { Row } from "@/lib/calendar";
import { REMINDERS, shortDay } from "@/lib/days";

type Found = Row & { on: boolean; guess?: boolean }; // guess: it had no date, so it's on the day that's open
const LOST = "That didn't go through. Check your connection and try again.";

// Paste a list or a screenshot of one, check what the AI found, and add it all with one press.
// "day" is the one that's open on the calendar: what has no date goes there, or it wouldn't show.
export function AddList({ day: open }: { day?: string }) {
  const [text, type] = useState(""), [rows, set] = useState<Found[]>(), [calendar, show] = useState(true), [problem, say] = useState(""), [done, finish] = useState<{ words: string; day: string | null; one: boolean }>();
  const [reading, read] = useTransition(), [saving, save] = useTransition(), router = useRouter();
  const picked = rows?.filter((r) => r.on) ?? [];
  const change = (i: number, to: Partial<Found>) => set(rows!.map((r, n) => (n === i ? { ...r, ...to } : r)));
  const look = (file?: File) => read(async () => {
    say(""); finish(undefined);
    const f = new FormData(), small = file && (await shrink(file));
    if (file && !small) return say("That file won't open as a picture. Try a JPG, a PNG or a screenshot.");
    f.set("text", text); if (small) f.set("photo", small);
    const found = await readList(f).catch(() => LOST);
    if (typeof found === "string") return say(found);
    set(found.map((r) => ({ ...r, on: true, day: r.day ?? open ?? null, guess: !r.day && Boolean(open) }))); show(true);
  });
  const add = () => save(async () => {
    say("");
    const r = await addTodos(picked.map(({ on, guess, ...row }) => row), calendar).catch(() => LOST);
    if (typeof r === "string") return say(r);
    const day = picked.map((p) => p.day).filter(Boolean).sort()[0] ?? null, loose = picked.filter((p) => !p.day).length;
    finish({ words: [r.added ? `Added ${r.added} to your to-do list${calendar && day ? " and calendar" : ""}.` : "", r.there ? `${r.there} ${r.there === 1 ? "was" : "were"} already on it.` : "", loose ? `${loose} with no date: look under Short-term on To do.` : "", !calendar && day ? "On To do, press Show more to see later days." : "", r.warn ? "The reminders couldn't be set. Press Edit on one of them and save it again." : ""].filter(Boolean).join(" "), day: calendar ? day : null, one: picked.length === 1 });
    set(undefined); type("");
    if (open && calendar && day) router.push(`/calendar?day=${day}#month`); // so they see it land
  });
  const file = (all: DataTransfer) => [...all.files].find((f) => f.type.startsWith("image/"));
  return (
    <details className="add add-list"><summary>Add a list with AI</summary><div>
      {reading ? <div className="writing" role="status"><i aria-hidden="true" />Reading your list. It can take a minute, so keep this page open.</div>
        : rows ? <>
          <p><b>Check it first.</b> AI can get a date wrong. Change anything here, and untick what you don&apos;t want.</p>
          <ul className="found">{rows.map((r, i) => (
            <li key={i} className={r.on ? undefined : "off"}>
              <input type="checkbox" checked={r.on} aria-label={`Add ${r.title}`} onChange={() => change(i, { on: !r.on })} />
              <input value={r.title} maxLength={120} aria-label="Name" autoComplete="off" onChange={(e) => change(i, { title: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && picked.length === 1 && !saving) add(); }} />
              <div className="when">
                <input type="date" value={r.day ?? ""} aria-label={`Date of ${r.title}`} onChange={(e) => change(i, e.target.value ? { day: e.target.value, guess: false } : { day: null, at: null, remind: null, guess: false })} />
                <input type="time" value={r.at ?? ""} disabled={!r.day} aria-label={`Time of ${r.title}`} onChange={(e) => change(i, e.target.value ? { at: e.target.value } : { at: null, remind: null })} />
                <select value={r.remind ?? ""} disabled={!r.at} aria-label={`Reminder for ${r.title}`} onChange={(e) => change(i, { remind: e.target.value === "" ? null : Number(e.target.value) })}><option value="">No reminder</option>{REMINDERS.map(([m, name]) => <option key={m} value={m}>{name}</option>)}</select>
              </div>
              {r.guess ? <small>No date found, so it&apos;s on the day you have open. Change it if that&apos;s wrong.</small> : !r.day && <small>No date. Pick one, or it only goes on To do, under Short-term.</small>}
            </li>))}</ul>
          <label className="check"><input type="checkbox" checked={calendar} onChange={() => show(!calendar)} />Show these on my calendar</label>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <div className="buttons"><button type="button" disabled={saving || !picked.length} onClick={add}>{saving ? "Adding…" : rows.length === 1 && picked.length ? "Add it" : picked.length === rows.length ? `Add all ${rows.length}` : `Add ${picked.length}`}</button>
            <button type="button" className="plain" disabled={saving} onClick={() => { set(undefined); say(""); }}>Go back</button></div>
        </> : <form onSubmit={(e) => { e.preventDefault(); look(); }} onPaste={(e) => { const f = file(e.clipboardData); if (f) { e.preventDefault(); look(f); } }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const f = file(e.dataTransfer); if (f) { e.preventDefault(); look(f); } }}>
          {done && <p role="status"><b>{done.words}</b>{done.day && <> <Link href={`/calendar?day=${done.day}#month`}>{done.one ? `See it on ${shortDay(done.day)}` : "See the first one"}</Link></>}</p>}
          <textarea value={text} maxLength={8000} aria-label="Your list" placeholder={"Paste your list, a message or a screenshot\nFeb 6: submit Outreachy\nMar 15: GSoC opens, 3:30 PM"} onChange={(e) => type(e.target.value)} />
          {problem && <p className="problem" role="alert">{problem}</p>}
          <div className="buttons"><button disabled={!text.trim()}>Read my list</button>
            <label className="button">Use a screenshot<input className="sr" type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) look(f); }} /></label></div>
          <small>It goes to an AI at NVIDIA to be read, and isn&apos;t kept here. Leave out anything private.</small>
        </form>}
    </div></details>
  );
}
