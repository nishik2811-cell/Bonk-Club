"use client";
import { TROUBLE } from "@/lib/named";
import { createContext, use, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { openBox } from "../box";
import { postedLectures, takeDriveKey } from "../classroom-actions";
import { fromDrive, getReady, keep, signedIn, type DriveKeys } from "@/lib/drive";
import { MOST_LECTURES, nameOf, readLecture, type Lecture } from "@/lib/lectures";

export const DriveContext = createContext<DriveKeys>(null);

// Google's sign-in takes the whole tab, so what's on the page is put aside here first and filled in again afterwards.
type Mine = Lecture & { row?: number }; // row: the exam it was added to, on a form with several
type Trip = { form: string; page: string; at: number; ids: string[]; row?: number; list: Mine[]; rows: number[]; boxes: [string, string, boolean][] };
const TRIP = "lectures", page = () => location.pathname + location.search, formOf = (name: string) => document.querySelector<HTMLFormElement>(`form[data-lectures="${name}"]`);
const boxesOf = (f: HTMLFormElement | null) => ([...(f?.elements ?? [])] as HTMLInputElement[]).filter((e) => e.name && e.type !== "hidden" && e.type !== "file");
function leave(form: string, ids: string[], list: Mine[], row?: number) {
  const f = formOf(form), trip: Trip = { form, page: page(), at: Date.now(), ids, row, list, rows: [...(f?.querySelectorAll<HTMLInputElement>("[name=row]") ?? [])].map((e) => Number(e.value)), boxes: boxesOf(f).map((e) => [e.name, e.value, e.checked]) };
  sessionStorage.setItem(TRIP, JSON.stringify(trip));
  const go = document.createElement("form"), back = document.createElement("input"); go.method = "post"; go.action = "/auth/classroom"; back.type = "hidden"; back.name = "back"; back.value = trip.page; go.append(back); document.body.append(go); go.submit();
}
function comeBack(form: string): Trip | undefined {
  try {
    const t: Trip = JSON.parse(sessionStorage.getItem(TRIP) ?? "null"); if (t?.form !== form || t.page !== page()) return;
    sessionStorage.removeItem(TRIP); return Date.now() - t.at < 30 * 60e3 ? t : undefined;
  } catch { return; }
}
function fill({ form, boxes }: Trip) {
  const f = formOf(form); if (!f) return;
  const fold = f.closest("details"); if (fold) fold.open = true;
  if (f.closest("[hidden]")) document.querySelector<HTMLInputElement>(".ways input:not(:checked)")?.click();
  boxesOf(f).forEach((e, i) => {
    const [name, value, checked] = boxes[i] ?? []; if (e.name !== name) return;
    if (e.type === "checkbox" || e.type === "radio") { if (checked !== e.checked && (checked || e.type === "checkbox")) e.click(); return; }
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value")!.set!.call(e, value); e.dispatchEvent(new Event("input", { bubbles: true })); // so React hears of it
  });
}

// The buttons that add lecture files, and the ones added so far. "form" is the name on the form they're for; "rows" hears which exams it had. "had" is what's in the plan already.
// Where each exam has its own, box(row) is the buttons and files of one exam, and forget(row) is for when that exam goes.
export function useLectures(form: string, rows?: (n: number[]) => void, had: string[] = []) {
  const [list, set] = useState<Mine[]>([]), [reading, read] = useState(0), [at, look] = useState<number>(), [problem, say] = useState(""), [opening, open] = useState(false), [classes, showClasses] = useState<{ row?: number }>(), [listing, showing] = useState(false), [asking, ask] = useState<{ ids: string[]; row?: number }>(), asked = asking?.ids, [trip, came] = useState<Trip>(), keys = use(DriveContext);
  const take = async (f: File | string, row?: number, id?: string) => {
    let l: Mine | string = typeof f === "string" ? f : await readLecture(f);
    if (id && typeof l !== "string") l = { ...l, file: id, ...((f as File).lastModified && { at: (f as File).lastModified }) }; // a file on their device only knows when it was downloaded
    if (typeof l === "string") say(l); else set((now) => { const mine = { ...l, ...(row !== undefined && { row }) }, rest = now.filter((x) => x.name !== mine.name || x.row !== row); if (rest.length >= MOST_LECTURES) { say(`That's ${MOST_LECTURES} lectures, which is the most for one plan.`); return now; } return [...rest, mine]; });
    read((n) => n - 1);
  };
  const add = async (files: File[], row?: number) => {
    say(""); look(row); read(files.length);
    for (const f of files) await take(f, row);
  };
  // What was asked of Google stays until it's here or they leave it out, so a plan is never written without it by accident.
  const drive = (only: string[] = [], row?: number) => {
    say(""); look(row); if (!signedIn()) { leave(form, only, list, row); return open(true); }
    open(true); ask({ ids: only, row });
    fromDrive(keys!, read, (f, id) => take(f, row, id), only, showing).then((got) => { const rest = only.filter((id) => !got.includes(id)); ask(rest.length ? { ids: rest, row } : undefined); }, (e) => say(e instanceof Error ? e.message : "Google didn't answer. Try again.")).finally(() => { open(false); read(0); });
  };
  useEffect(() => {
    const t = comeBack(form); if (t) { set(t.list); look(t.row); ask({ ids: t.ids, row: t.row }); rows?.(t.rows); came(t); }
    const again = (e: PageTransitionEvent) => { if (e.persisted) open(false); }; // they pressed Back at Google
    addEventListener("pageshow", again); return () => removeEventListener("pageshow", again);
  }, []);
  useEffect(() => {
    if (!trip) return;
    fill(trip);
    takeDriveKey().catch(() => null).then((k) => { [...document.querySelectorAll<HTMLElement>(".connect")].find((e) => e.offsetParent)?.scrollIntoView({ block: "center" }); if (k) { keep(k); drive(trip.ids, trip.row); } else say("Google's sign-in didn't finish. Try it again, with the account that has your lectures."); });
  }, [trip]);
  const box = (row?: number) => {
    const mine = list.filter((l) => l.row === row), here = at === row, waits = asking && asking.row === row, other = asking && !waits, late = other ? "Finish the files another exam is waiting for first" : undefined;
    return {
      list: mine, problem: here ? problem : "",
      button: (words: string) => <label className="files">{reading && here ? (words === "+" ? "…" : "Reading…") : words}<input className="sr" type="file" aria-label="Add lecture files" multiple accept=".pdf,.ppt,.pptx,.doc,.docx,.sql,text/*" disabled={reading > 0 || opening} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) add(files, row); }} /></label>,
      drive: (words: string) => keys && <button type="button" className="files" title={late} disabled={opening || reading > 0 || other} onPointerEnter={() => { getReady().catch(() => {}); }} onFocus={() => { getReady().catch(() => {}); }} onClick={() => drive(asked, row)}>{opening && here && !reading ? "Opening…" : words}</button>,
      classroom: (words: string) => keys && <button type="button" className="files" title={late} disabled={opening || reading > 0 || other} onClick={() => showClasses({ row })}>{words}</button>,
      classes: classes && classes.row === row && <Classes most={MOST_LECTURES - had.length - list.length} had={[...had, ...mine.map((l) => l.name)]} close={() => showClasses(undefined)} choose={(ids) => drive(ids, row)} />,
      chosen: <>{listing && here && createPortal(<p className="google-tip" role="status">{asked?.length === 1 ? "Click the file, then Select" : "Click the first file, hold Shift and click the last, then Select"}</p>, document.body)}{waits && asked && reading === 0 && <div className="connect" role="status"><div><b>{asked.length ? `${asked.length} ${asked.length === 1 ? "file isn't" : "files aren't"} added yet` : "Nothing from Google Drive is added yet"}</b><small>{opening ? "Pick them in Google's list, then Select." : "Still to be picked in Google's list."}</small></div><span className="adds">{!opening && <button type="button" className="small" onClick={() => drive(asked, row)}>Pick them at Google</button>}<button type="button" className="plain" onClick={() => { ask(undefined); say(""); }}>Leave out</button></span></div>}{mine.length > 0 && <ul className="chosen">{mine.map((l) => <li key={l.name}><span>{l.name}</span><small>{l.pages} {l.pages === 1 ? "page" : "pages"}{l.text ? `, ${l.words.toLocaleString("en")} words read` : ". It's only pictures, so the planner can't see what's in it"}</small><button type="button" className="plain" aria-label={`Remove ${l.name}`} onClick={() => set(list.filter((x) => x !== l))}>Remove</button></li>)}</ul>}</>,
    };
  };
  return {
    ...box(), box, put: (l: Lecture[]) => set(l), reading: reading > 0 || Boolean(asked), busy: reading > 0 || opening,
    forget: (row: number) => { set(list.filter((l) => l.row !== row)); if (asking?.row === row) ask(undefined); },
  };
}
// What the teachers posted, by class. It sits outside the page's form, so Enter in the search box doesn't send that.
// React still passes its events up to that form, so sending the one in here has to stop here.
function Classes({ most, had, close, choose }: { most: number; had: string[]; close: () => void; choose: (ids: string[]) => void }) {
  const box = useRef<HTMLDialogElement>(null), [got, set] = useState<Awaited<ReturnType<typeof postedLectures>>>(), [ticked, tick] = useState<string[]>([]), [find, look] = useState("");
  useEffect(() => { openBox(box.current); getReady().catch(() => {}); postedLectures().then(set, () => set("failed")); }, []);
  const list = Array.isArray(got) ? got : [], has = list.filter((c) => c.files.length), none = list.filter((c) => !c.files.length), count = has.reduce((n, c) => n + c.files.length, 0), seek = find.trim().toLowerCase();
  const found = has.map((c) => ({ ...c, all: c.files.length, files: c.name.toLowerCase().includes(seek) ? c.files : c.files.filter((f) => `${f.title} ${f.post}`.toLowerCase().includes(seek)) })).filter((c) => c.files.length);
  const free = (c: { files: { id: string; title: string }[] }) => c.files.filter((f) => !had.includes(nameOf(f.title))).map((f) => f.id);
  const all = (ids: string[]) => tick(ids.every((id) => ticked.includes(id)) ? ticked.filter((id) => !ids.includes(id)) : [...new Set([...ticked, ...ids])].slice(0, most));
  const flip = (id: string) => tick(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]), date = (at: number) => at > 0 && new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return createPortal(
    <dialog ref={box} className="posted" aria-labelledby="classes-title" onSubmit={(e) => e.stopPropagation()} onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <header><h2 id="classes-title">Pick from Classroom</h2><button type="button" className="plain" onClick={close}>Close</button></header>
      {!got && <p role="status">Looking through your classes…</p>}
      {(got === "failed" || got === "off" || got === "blocked") && <><p className="problem" role="alert">{TROUBLE[got]}</p><p>You can still add the files from your device, or with Google Drive.</p></>}
      {got === "blocked" && <form action="/auth/classroom" method="post"><input type="hidden" name="to" value="planner" /><button>Connect again</button></form>}
      {(got === "connect" || got === "again") && <form action="/auth/classroom" method="post"><input type="hidden" name="to" value="planner" /><p>{got === "connect" ? "Connect Classroom with your college account to see what your teachers posted, class by class." : "Connect Classroom once more, so it can also show what your teachers posted."} Tick every box Google shows. It can only read.</p><p>Do this before you fill in the plan: the page opens fresh afterwards.</p><button>{got === "connect" ? "Connect Classroom" : "Connect again"}</button></form>}
      {Array.isArray(got) && <>
        <p>{count ? `${count} ${count === 1 ? "file" : "files"} from your teachers in ${has.length} ${has.length === 1 ? "class" : "classes"}, newest first.` : "Your teachers haven't posted any files that can be read here."}</p>
        {count > 0 && <input type="search" aria-label="Find a lecture" placeholder="Find by name, topic or class" value={find} onChange={(e) => look(e.target.value)} />}
        <div className="by-class">
          {found.map((c) => <details key={`${c.id}${seek && "?"}`} open={Boolean(seek) || has.length === 1}><summary><b>{c.name}</b><small>{seek ? `${c.files.length} of ${c.all}` : c.all}</small></summary>
            <ul>{free(c).length > 1 && <li className="all"><label><input type="checkbox" checked={free(c).every((id) => ticked.includes(id))} disabled={ticked.length >= most && !free(c).some((id) => ticked.includes(id))} onChange={() => all(free(c))} /><span>All {free(c).length}{seek ? " found here" : had.length && free(c).length < c.files.length ? " not added yet" : " files"}</span></label></li>}
              {c.files.map((f) => { const added = had.includes(nameOf(f.title)); return <li key={f.id}><label><input type="checkbox" checked={added || ticked.includes(f.id)} disabled={added || (!ticked.includes(f.id) && ticked.length >= most)} onChange={() => flip(f.id)} /><span>{f.title}<small>{[added && "Already added", f.post !== f.title && f.post, date(f.at)].filter(Boolean).join(" · ")}</small></span></label></li>; })}</ul>
            {c.other.length > 0 && <details><summary><small>{c.other.length} more can&apos;t be read here</small></summary><small>{c.other.join(", ")}</small></details>}
          </details>)}
          {seek && !found.length && <p>Nothing called that.</p>}
          {!seek && none.length > 0 && <p><small>Nothing to read in {none.map((c) => c.name).join(", ")}.</small></p>}
          {list.some((c) => c.failed) && <p className="problem" role="alert">Some of {list.filter((c) => c.failed).map((c) => c.name).join(", ")} couldn&apos;t be read.</p>}
        </div>
        {count > 0 && <footer><small>{ticked.length >= most ? `That's ${MOST_LECTURES} lectures, the most for one plan.` : "Google asks you to allow new ones: use the same college account and pick the same files in its list. This page comes back as you left it."}</small><button type="button" disabled={!ticked.length} onClick={() => { close(); choose(ticked); }}>{ticked.length ? `Add ${ticked.length}` : "Add"}</button></footer>}
      </>}
    </dialog>, document.body);
}
// "row" is the exam they're for, on a form where each has its own.
export function LectureBox({ files, row }: { files: ReturnType<typeof useLectures>; row?: number }) {
  const { list, problem, button, classroom, drive, chosen, classes } = files.box(row), many = row !== undefined;
  return (
    <fieldset><legend>{many ? "Lectures for this exam (optional)" : "Your lectures (optional)"}</legend>
      {chosen}<div className="adds">{button(list.length ? "Add more" : "Add PDF, Word or PowerPoint")}{classroom("Pick from Classroom")}{drive("Google Drive")}</div>{classes}
      <input type="hidden" name={many ? `lectures-${row}` : "lectures"} value={JSON.stringify(list)} />
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!many && <LecturesNote />}
    </fieldset>
  );
}
export const LecturesNote = () => <small>Long and hard ones get more of your time. The files stay on your device. The words on their pages go to the AI, so it can plan from them.</small>;
