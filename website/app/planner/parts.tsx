import Link from "@/app/link";
import { fileLink, filesOn, type Lecture } from "@/lib/lectures";
import { named } from "@/lib/named";
import { minutesText, shortDay, weekday } from "@/lib/days";
import { asIf, pace, paceText, place, timed as byTimer, type Placed, type Plan, type Source, type Topic } from "@/lib/plan";
import { Mark } from "../day-list";
import { DropTopic, Tick } from "./planner-ui";

export { shortDay };
// Titles in another script often come out of a PDF broken, so those show the site instead.
export const Links = ({ sources, files = [] }: { sources: Source[]; files?: Lecture[] }) => sources.length + files.length > 0 && <p className="links">{files.map((l) => <a key={l.file} href={fileLink(l)} target="_blank" rel="noopener noreferrer">{l.name}<span className="sr"> (opens at Google)</span></a>)}{sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer nofollow">{/\p{Script=Latin}/u.test(s.title) ? s.title : new URL(s.url).host.replace(/^www\./, "")}<span className="sr"> (opens in a new tab)</span></a>)}</p>;
// A topic's name opens the file it's about. The rest of its row still opens what to do.
export const Name = ({ name, file }: { name: string; file?: Lecture }) => (file?.file ? <a href={fileLink(file)} target="_blank" rel="noopener noreferrer">{name}<span className="sr"> (opens {file.name} at Google)</span></a> : name);
const SAYS: Record<Placed["state"], string> = { done: "Done", today: "Today", later: "", nofit: "Doesn't fit yet" };

// Finished by the timer alone, without a tick.
const timed = (plan: Plan, t: Topic, i: number) => plan.state === "active" && !t.done && byTimer(plan, i);
export const doneCount = (plan: Plan, topics: Topic[]) => topics.filter((t, i) => t.done || timed(plan, t, i)).length;

export function Topics({ plan, topics, today }: { plan: Plan; topics: Topic[]; today: string }) {
  const going = plan.state === "active", at = place(asIf(plan, today), today), files = filesOn(plan.lectures, topics);
  return <ol className="topics">{topics.map((t, i) => (
    <li key={`${i} ${t.topic}`} className={[at[i]?.state !== "done" && at[i]?.state, going && "ticking", (t.done || timed(plan, t, i)) && "done"].filter(Boolean).join(" ")}>
      {going && <Tick plan={plan.id} n={i + 1} name={named(t)} done={Boolean(t.done)} timed={timed(plan, t, i)} />}
      <span className="tag soft">{t.done ? "Done" : SAYS[at[i].state] || shortDay(at[i].day!)}</span>
      <details><summary><Name name={named(t)} file={files[i][0]} /></summary><p>{t.task}</p><Links sources={t.sources} files={files[i]} /></details>
      {going && !timed(plan, t, i) && plan.count > 1 && <DropTopic plan={plan.id} n={i + 1} name={named(t)} />}
    </li>))}</ol>;
}
// The next week, when some days get more than others, and why.
export function NextDays({ plan, today }: { plan: Plan; today: string }) {
  const { days, loads, uneven, done } = pace(asIf(plan, today), today), room = plan.room;
  if (!uneven || done || !room) return null;
  const why = (d: string) => { const classes = room.classes[weekday(d)], other = room.week[weekday(d)] - classes + (room.dates[d] ?? 0); return [classes && `${minutesText(classes)} of classes`, other && `${minutesText(other)} of other things`].filter(Boolean).join(", ") || "Free"; };
  return (
    <>
      <h2 className="tag soft">Your next days</h2>
      <ol className="loads">{days.slice(0, 7).map((d, i) => <li key={d}><span>{d === today ? "Today" : shortDay(d)}</span><div><div className="bar" aria-hidden="true"><i style={{ width: `${(loads[i] / Math.max(...loads)) * 100}%` }} /></div><small>{why(d)}</small></div><b>{minutesText(loads[i])}</b></li>)}</ol>
      <p className="quiet">Freer days get more. It looks at your timetable, to-dos, exams, goals and other plans every morning, so what you add today counts from tomorrow.</p>
    </>
  );
}
// Today if the plan has something today, or else the next day it does.
const nearest = (plan: Plan, today: string) => { const at = place(plan, today); return at.some((x) => x.day === today) ? today : at.find((x) => x.day)?.day; };
// The tick beside a plan's name: everything it has that day at once.
export function DayTick({ plan, topics, today, day = nearest(plan, today) }: { plan: Plan; topics: Topic[]; today: string; day?: string | null }) {
  const on = place(plan, today).filter((x) => x.day && x.day === day), left = on.filter(({ i }) => !timed(plan, topics[i], i));
  if (!on.length) return <Mark done={false} />;
  return <Tick plan={plan.id} n={left.map(({ i }) => i + 1)} name={`All of ${plan.goal}, ${day === today ? "today" : shortDay(day!)}`} done={left.length > 0 && left.every(({ i }) => topics[i].done)} timed={!left.length} />;
}
// What a plan has for one day, with its name over it. Today also says when what's left doesn't fit.
export function PlanDay({ plan, topics, today, day }: { plan: Plan; topics: Topic[]; today: string; day: string }) {
  const on = place(plan, today).filter((x) => x.day === day), stuck = day === today && !pace(plan, today).fits, files = filesOn(plan.lectures, topics);
  if (!on.length && !stuck) return null;
  return (
    <section className="plan-day">
      <h3>{on.length > 0 && <DayTick plan={plan} topics={topics} today={today} day={day} />}<Link href={`/planner?plan=${plan.id}`}>{plan.goal}</Link></h3>
      <ul>{on.map(({ i }) => { const t = topics[i], name = named(t), full = timed(plan, t, i); return <li key={`${i} ${name}`} className={t.done || full ? "done" : undefined}><Tick plan={plan.id} n={i + 1} name={name} done={Boolean(t.done)} timed={full} /><details><summary><Name name={name} file={files[i][0]} /></summary><p>{t.task}</p><Links sources={t.sources} files={files[i]} /></details>{!full && plan.count > 1 && <DropTopic plan={plan.id} n={i + 1} name={name} />}</li>; })}</ul>
      {stuck && <p className="rescue">What&apos;s left doesn&apos;t fit in {minutesText(plan.minutes)} a day any more. <Link href={`/planner?plan=${plan.id}`}>Choose what to do</Link></p>}
    </section>
  );
}
// What the plan has for today, or next when there's nothing today, and why today's time is what it is.
// "under" is for below its goal in the day's list, which says the name already. "title" is for when that goal isn't in the list.
export function PlanToday({ plan, topics, today, title, under }: { plan: Plan; topics: Topic[]; today: string; title?: boolean; under?: boolean }) {
  const day = nearest(plan, today), on = day === today, next = on ? null : day, now = place(plan, today).filter((x) => x.day && x.day === day && (on || title || under)), all = now.length > 0 && <DayTick plan={plan} topics={topics} today={today} />;
  const { fits, days } = pace(plan, today), why = paceText(plan, today), away = title || under, files = filesOn(plan.lectures, topics);
  return (
    <section className="plan-today">
      {title ? <h3>{all}<Link href={`/planner?plan=${plan.id}`}>{plan.goal}</Link><small>{doneCount(plan, topics)} of {plan.count} done</small></h3> : !under && <h3>{all}Today</h3>}
      {!on && fits && <p className="quiet">{next ? `Nothing from this plan today. ${away ? `Next, on ${shortDay(next)}:` : `It goes on ${shortDay(next)}.`}` : days.length ? "" : "That's the whole plan done."}</p>}
      {now.map(({ i }) => { const t = topics[i], name = named(t), full = timed(plan, t, i); return <div key={`${i} ${name}`} className={t.done || full ? "done" : undefined}><Tick plan={plan.id} n={i + 1} name={name} done={Boolean(t.done)} timed={full} /><div><strong><Name name={name} file={files[i][0]} /></strong><p>{t.task}</p><Links sources={t.sources} files={files[i]} /></div>{!full && plan.count > 1 && <DropTopic plan={plan.id} n={i + 1} name={name} />}</div>; })}
      {fits ? why && <p className="quiet">{why}</p> : away && <p className="rescue">What&apos;s left doesn&apos;t fit in {minutesText(plan.minutes)} a day any more. <Link href={`/planner?plan=${plan.id}`}>Choose what to do</Link></p>}
    </section>
  );
}
