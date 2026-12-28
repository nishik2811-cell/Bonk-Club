import Link from "@/app/link";
import { redirect } from "next/navigation";
import { DayList } from "../day-list";
import { Badge } from "../badge";
import { FriendRows, LatelyHit } from "../friends/friends-ui";
import { Hero } from "../hero";
import { NewDay } from "../new-day";
import { Classroom } from "../classroom";
import { DayTick, PlanToday } from "../planner/parts";
import { ClassesToday } from "../timetable/today";
import { ExamList, TodoList, Todos } from "../calendar/calendar-ui";
import { examsOf, inDays, pastTodos, todosOf } from "@/lib/calendar";
import { minutes, timetableOf } from "@/lib/timetable";
import { addDays, dayFor, weekday } from "@/lib/days";
import { query } from "@/lib/db";
import { dayItems, myGoals } from "@/lib/goals";
import { friendsNow, lately } from "@/lib/friends";
import { award, BADGES, badgesOf, facts } from "@/lib/profile";
import { activePlans, topicsOf } from "@/lib/plan";
import { progress } from "@/lib/progress";
import { firstSteps, stepsDone } from "@/lib/guide";
import { recapReady } from "@/lib/recap";
import { me } from "@/lib/session";
import { timerNow } from "@/lib/timer";

const longDay = (day: string) => new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z"));

export default async function Today({ searchParams }: { searchParams: Promise<{ classroom?: string }> }) {
  const person = await me();
  if (!person) redirect("/sign-in");
  const today = dayFor(person), before = addDays(today, -1);
  await award(query, person.id, await facts(query, person.id, person));
  const [items, earlier, goals, [mine], friends, badges, plans, classes, { timer }] = await Promise.all([dayItems(query, person.id, today), dayItems(query, person.id, before), myGoals(query, person.id, today), progress(query, person.id, [person.id], person), friendsNow(query, person.id, person), badgesOf(query, person.id), activePlans(query, person.id, today), timetableOf(query, person.id), timerNow(query, person.id)]);
  const [ready, steps, todos, late, exams, hits] = await Promise.all([recapReady(query, person.id, today), person.guide < 2 ? firstSteps(query, person.id) : null, todosOf(query, person.id, today), pastTodos(query, person.id, before, before), examsOf(query, person.id, today), lately(query, person.id, today)]);
  const topics = await Promise.all(plans.map((p) => topicsOf(query, p.id)));
  const now = minutes(new Intl.DateTimeFormat("en-GB", { timeZone: person.time_zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()));
  const fresh = badges.filter((b) => b.fresh).at(-1)?.badge;
  // The numbers count goals and to-dos: today's, late ones and whatever was ticked today. The streak only ever looks at goals.
  const all = [...items, ...todos.filter((t) => t.done || (t.day && t.day <= today))], done = all.filter((i) => i.done).length, was = [...earlier, ...late];
  const streak = mine && mine.streak > 0 && <><b>{mine.streak}-day streak</b>{items.some((i) => !i.done) && " · finish today's goals to make it " + (mine.streak + 1)}</>;
  const heading = !all.length ? (goals.length ? "Nothing set for today." : `Welcome, ${person.name}.`) : done === all.length ? "All done today." : `${done} of ${all.length} done`;
  const top = <Hero on="today"><p className="tag">{longDay(today)}</p><h1>{heading}</h1>{streak && <p className="streak-line">{streak}</p>}</Hero>;
  return (
    <>
      {top}
      <section className="page">
        <NewDay person={person} />
        {steps && stepsDone(steps) < 3 && <Link className="note" href="/guide"><b>First steps</b><span>{stepsDone(steps)} of 3 done</span></Link>}
        {ready && <Link className="note" href="/week?recap"><b>Your week is ready</b><span>Hours, streak and who got bonked</span></Link>}
        {items.length > 0 && <DayList items={items} day={today} timer={timer?.state === "studying" || timer?.state === "paused" ? timer.goal_id ?? "0" : ""} under={Object.fromEntries(plans.map((p, i) => [p.goal_id!, <PlanToday key={p.id} plan={p} topics={topics[i]} today={today} under />]))} ticks={Object.fromEntries(plans.map((p, i) => [p.goal_id!, <DayTick key={p.id} plan={p} topics={topics[i]} today={today} day={today} />]))} />}
        {plans.map((p, i) => !items.some((x) => x.line === p.goal_id) && <PlanToday key={p.id} plan={p} topics={topics[i]} today={today} title />)}
        {!items.length && (goals.length ? <p>Enjoy the day off. Days with nothing set don't break your streak.</p> : <p>Start with one thing you want to keep up. <Link href="/goals">Add your first goal</Link></p>)}
        <ClassesToday classes={classes} day={weekday(today)} now={now < person.day_ends * 60 ? now + 1440 : now} />
        <h2 className="big">To do</h2>
        <Todos todos={todos} today={today} />
        <p className="quiet"><Link href="/todo">Your whole to-do list</Link>, with your plans and long-term goals</p>
        <Classroom person={person} said={(await searchParams).classroom} />
        {exams.length > 0 && <><h2 className="tag soft"><Link href="/calendar">Exams coming up</Link></h2><ExamList exams={exams.slice(0, 4).map((e) => ({ ...e, when: inDays(e.day, today) }))} /></>}
        {was.length > 0 && (
          <details className="earlier" open={Boolean(mine?.rescue)}>
            <summary>Yesterday: {was.filter((i) => i.done).length} of {was.length} done</summary>
            {mine && mine.rescue > 1 ? <p className="rescue">Did you do these but forget to tick them? Tick them here to keep your {mine.rescue}-day streak.</p>
              : <p className="quiet">Forgot to tick something? You can fill it in any time. <Link href="/todo#older">Older days</Link></p>}
            {earlier.length > 0 && <DayList items={earlier} day={before} />}
            <TodoList todos={late} today={today} day={before} />
          </details>
        )}
        {fresh && <Link className="earned" href="/profile"><Badge badge={fresh} /><span><b>New badge: {BADGES[fresh].name}</b><small>Share it with your friends</small></span></Link>}
        <h2 className="tag soft">Friends today</h2>
        {friends.length ? <FriendRows friends={friends} /> : <p className="quiet"><Link href="/friends">Find your friends</Link> to see how their day is going.</p>}
        <LatelyHit hits={hits} today={today} />
      </section>
    </>
  );
}
