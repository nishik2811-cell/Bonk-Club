import Link from "next/link";
import { redirect } from "next/navigation";
import { PLACES, type Place } from "../art";
import { Hero } from "../hero";
import { skipGuide } from "../together-actions";
import { query } from "@/lib/db";
import { firstSteps, sawGuide, stepsDone } from "@/lib/guide";
import { me } from "@/lib/session";

// What each page is for, in the order someone new would need them.
const PAGES: [string, Partial<Record<Place, string>>][] = [
  ["Most days", { today: "What's on today, ready to tick off.", study: "A timer for anything. It stays beside every page.", todo: "Everything still to do, day by day." }],
  ["With friends", { friends: "See who's focusing, join them, or bonk them.", week: "The leaderboard, your graphs and last week's recap." }],
  ["When there's a lot coming up", { planner: "Say what you want done and by when, and it writes a plan.", calendar: "Exams and dates.", timetable: "Your classes. A photo is enough.", goals: "What you want to keep up, and for how long." }],
  ["The rest", { cat: "A cat for your computer, with your timer in it.", profile: "Your badges, stories and settings." }],
];
export default async function Guide() {
  const person = await me();
  if (!person) redirect("/sign-in");
  const [steps] = await Promise.all([firstSteps(query, person.id), sawGuide(query, person.id)]), done = stepsDone(steps);
  const todo = [
    { done: steps.goal, href: "/goals", name: "Pick one thing to keep up", why: "Studying, the gym, guitar. One is plenty to start with." },
    { done: steps.session, href: "/study", name: "Do a focus session", why: "25 minutes, then a break. Name it, or don't." },
    { done: steps.friend, href: "/friends", name: "Bring a friend", why: "They see how your day is going, and can bonk you when you slack off." },
  ], next = todo.findIndex((s) => !s.done);
  return (
    <>
      <Hero on="today"><p className="tag">{done === 3 ? "You're all set" : "Three steps and you're in"}</p><h1>Welcome, {person.name}.</h1></Hero>
      <section className="page">
        <ol className="first">{todo.map((s, i) => <li key={s.href} className={s.done ? "done" : undefined}><i aria-hidden="true">{s.done ? "✓" : i + 1}</i><span><b>{s.name}</b><small>{s.done ? "Done" : s.why}</small></span>{!s.done && <Link className={i === next ? "button" : "button small"} href={s.href} aria-label={s.name}>Go</Link>}</li>)}</ol>
        <h2 className="big">What each page is for</h2>
        <p className="quiet">You only need the first few. The rest can wait until you want it.</p>
        {PAGES.map(([when, pages]) => <section key={when}><h3 className="tag soft">{when}</h3><ul className="about-places">{(Object.entries(pages) as [Place, string][]).map(([key, what]) => <li key={key}><Link href={PLACES[key].href} prefetch={false}>{PLACES[key].name}</Link><span>{what}</span></li>)}</ul></section>)}
        <form action={skipGuide} className="out"><button className="small">{done === 3 || person.guide === 2 ? "Back to the start" : "I'll find my own way"}</button></form>
      </section>
    </>
  );
}
