import Link from "@/app/link";
import { redirect } from "next/navigation";
import { AddList } from "../calendar/add-list";
import { TodoList, Todos } from "../calendar/calendar-ui";
import { Assignments } from "../classroom";
import { DayList } from "../day-list";
import { AimForm, AimTodo } from "../goals/aims";
import { Hero } from "../hero";
import { More, MoreOld } from "./more";
import { Tick } from "../planner/planner-ui";
import { PlanDay, shortDay } from "../planner/parts";
import { aimsOf } from "@/lib/aims";
import { entriesOf, firstDay, pastTodos, pastTopics, repeatsOf, todosOf } from "@/lib/calendar";
import { homeworkOf } from "@/lib/classroom";
import { NewDay } from "../new-day";
import { addDays, dayFor } from "@/lib/days";
import { query } from "@/lib/db";
import { dayItems } from "@/lib/goals";
import { activePlans, topicsOf } from "@/lib/plan";
import { me } from "@/lib/session";
import { canRead } from "@/lib/timetable";

export const maxDuration = 300; // reading a list can take a minute

const OPEN = 5, AHEAD = 15, OLD = 2, FURTHER = 5, OLDEST = 92; // days that show at once, how many there are with "Show more", and the same for days that are over
const longAgo = (day: string, today: string) => (day === addDays(today, -1) ? <>Yesterday<small>{shortDay(day)}</small></> : shortDay(day));
// What was on a day that's over, all of it still open to change: goals, what their plans had done by then, and to-dos.
async function Old({ days, me, today }: { days: string[]; me: string; today: string }) {
  const [goals, todos, topics] = await Promise.all([Promise.all(days.map((d) => dayItems(query, me, d))), pastTodos(query, me, days.at(-1)!, days[0]), pastTopics(query, me, days.at(-1)!, days[0])]);
  return days.map((day, i) => {
    const items = goals[i], mine = todos.filter((t) => t.on === day), done = topics.filter((t) => t.on === day), all = [...items, ...mine];
    if (!all.length && !done.length) return null;
    const List = ({ of }: { of: typeof done }) => <ul>{of.map((t) => <li key={t.n} className="done"><Tick plan={t.plan} n={t.n} name={t.topic} done timed={false} /><span>{t.topic}</span></li>)}</ul>;
    const under = (line: string) => done.filter((t) => t.line === line), alone = [...new Set(done.filter((t) => !items.some((x) => x.line === t.line)).map((t) => t.plan))];
    return (
      <section key={day} aria-label={shortDay(day)}>
        <h3 className="old">{longAgo(day, today)}{all.length > 0 && <small>{all.filter((x) => x.done).length} of {all.length} done</small>}</h3>
        {items.length > 0 && <DayList items={items} day={day} under={Object.fromEntries(items.map((x) => [x.line, under(x.line).length > 0 && <div className="plan-day"><List of={under(x.line)} /></div>]))} />}
        {alone.map((p) => { const of = done.filter((t) => t.plan === p); return <div className="plan-day" key={p}><h3><Link href={`/planner?plan=${p}`}>{of[0].goal}</Link></h3><List of={of} /></div>; })}
        <TodoList todos={mine} today={today} day={day} />
      </section>);
  });
}
// Everything there is to tick off, day by day, with what their plans have that day. Goals are on the side.
export default async function Page({ searchParams }: { searchParams: Promise<{ older?: string }> }) {
  const person = await me();
  if (!person) redirect("/sign-in");
  const today = dayFor(person), days = Array.from({ length: AHEAD }, (_, i) => addDays(today, i)), last = days[AHEAD - 1];
  const [list, again, plans, all, items, entries, work] = await Promise.all([todosOf(query, person.id, today), repeatsOf(query, person.id, days[1], last), activePlans(query, person.id, today), aimsOf(query, person.id, person.id), dayItems(query, person.id, today), entriesOf(query, person.id, person, today, today, last), homeworkOf(query, person.id)]);
  const asked = Math.trunc(Number((await searchParams).older)), first = await firstDay(query, person.id), count = Math.min(OLDEST, Math.max(OLD, asked || 0)), over = Array.from({ length: count }, (_, i) => addDays(today, -1 - i)).filter((d) => first && d >= first);
  const topics = await Promise.all(plans.map((p) => topicsOf(query, p.id))), aims = all.filter((a) => !a.done || a.fresh);
  const todos = [...list, ...again], ticks = items.filter((i) => !i.target_minutes);
  const shown = days.map((day, i) => ({ day, i, mine: todos.filter((t) => t.day && (i ? t.day === day : t.day <= day)), due: entries.filter((e) => e.day === day && (e.kind === "exam" || e.kind === "homework")) }));
  return (
    <>
      <Hero on="todo"><h1>To do</h1></Hero>
      <section className="page">
        <NewDay person={person} />
        {canRead() && <AddList />}
        <div className="todo-days">
          <More first={OPEN}>{shown.map(({ day, i, mine, due }) => (
            <section key={day} aria-label={i ? shortDay(day) : "Today"}>
              <h2 className="big">{i > 1 ? shortDay(day) : <>{i ? "Tomorrow" : "Today"}<small>{shortDay(day)}</small></>}</h2>
              {due.map((e) => <p className="due" key={e.kind + e.id}><b>{e.link ? <a href={e.link} target="_blank" rel="noopener noreferrer">{e.title}</a> : e.title}</b><small>{e.kind === "exam" ? "Exam" : "Due"}{e.note && ` · ${e.note}`}</small></p>)}
              {!i && ticks.length > 0 && <DayList items={ticks} day={today} />}
              {plans.map((p, n) => <PlanDay key={p.id} plan={p} topics={topics[n]} today={today} day={day} />)}
              <Todos todos={mine} today={today} day={day} quick={i ? "Add something" : "Add something for today"} />
            </section>))}
          <section aria-label="Later"><h2 className="big">Later</h2><Todos todos={todos.filter((t) => t.day && t.day > last)} today={today} /></section></More>
          {over.length > 0 && <section className="older" id="older" aria-label="Older days"><h2 className="big">Older days</h2><p className="quiet">Forgot to tick something? You can change any day, any time.</p>
            <Old days={over} me={person.id} today={today} />
            <MoreOld count={over.length} next={count < OLDEST && first! < over.at(-1)! ? count + FURTHER : undefined} less={over.length > OLD} />
          </section>}
        </div>
        <aside className="todo-side">
          <h2 className="big">Long-term</h2>
          {aims.length > 0 && <ul className="day">{aims.map((a) => <AimTodo key={a.id} aim={a} today={today} />)}</ul>}
          <details><summary>Add a long-term goal</summary><AimForm today={today} /></details>
          <h2 className="big">Short-term</h2>
          <Todos todos={todos.filter((t) => !t.day)} today={today} day="" quick="Add something for any day" />
          {work.length > 0 && <><h2 className="big">Assignments</h2><Assignments work={work} zone={person} /></>}
          <p className="quiet"><Link href="/planner">{plans.length ? "Your plans" : "Make a plan with AI"}</Link></p>
        </aside>
      </section>
    </>
  );
}
