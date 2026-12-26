import Link from "@/app/link";
import { redirect } from "next/navigation";
import { PLACES, type Place } from "../art";
import { Hero } from "../hero";
import { skipGuide } from "../together-actions";
import { ANSWERS, ORDER } from "./answers";
import { query } from "@/lib/db";
import { firstSteps, sawGuide, stepsDone } from "@/lib/guide";
import { me } from "@/lib/session";
import { MAIL } from "@/lib/site";

const words = (s: string) => s.split("*").map((w, i) => (i % 2 ? <b key={i}>{w}</b> : w));
// One page's answers. "all" is for the page they came from: everything is open already.
const About = ({ on, all }: { on: Place; all?: boolean }) => <section className="about" id={on}>
  <h3><Link href={PLACES[on].href} prefetch={false}>{PLACES[on].name}</Link></h3><p className="quiet">{ANSWERS[on].what}</p>
  {ANSWERS[on].answers.map(([ask, ...steps]) => <details key={ask} open={all}><summary>{ask}</summary>{steps.length > 1 ? <ol>{steps.map((s) => <li key={s}>{words(s)}</li>)}</ol> : <p>{words(steps[0])}</p>}</details>)}
</section>;
export default async function Guide({ searchParams }: { searchParams: Promise<{ on?: string }> }) {
  const person = await me();
  if (!person) redirect("/sign-in");
  const { on: asked } = await searchParams, on = asked && Object.hasOwn(PLACES, asked) ? (asked as Place) : undefined;
  const [steps] = await Promise.all([firstSteps(query, person.id), sawGuide(query, person.id)]), done = stepsDone(steps);
  const todo = [
    { done: steps.goal, href: "/goals", name: "Pick one thing to keep up", why: "Studying, the gym, guitar. One is plenty to start with." },
    { done: steps.session, href: "/study", name: "Do a focus session", why: "25 minutes, then a break. Name it, or don't." },
    { done: steps.friend, href: "/friends", name: "Bring a friend", why: "They see how your day is going, and can bonk you when you slack off." },
  ], next = todo.findIndex((s) => !s.done), fresh = done < 3 && person.guide < 2;
  return (
    <>
      <Hero>{on ? <><p className="tag">Guide</p><h1>How {on === "profile" ? "your page" : PLACES[on].name} works</h1></> : fresh ? <><p className="tag">Three steps and you&apos;re in</p><h1>Welcome, {person.name}.</h1></> : <><p className="tag">Guide</p><h1>How do I…?</h1></>}</Hero>
      <section className="page">
        {on && <><About on={on} all /><h2 className="big">Everything else</h2></>}
        {!on && fresh && <><ol className="first">{todo.map((s, i) => <li key={s.href} className={s.done ? "done" : undefined}><i aria-hidden="true">{s.done ? "✓" : i + 1}</i><span><b>{s.name}</b><small>{s.done ? "Done" : s.why}</small></span>{!s.done && <Link className={i === next ? "button" : "button small"} href={s.href} aria-label={s.name}>Go</Link>}</li>)}</ol>
          <h2 className="big">How do I…?</h2><p className="quiet">You only need the first few. The rest can wait until you want it.</p></>}
        {ORDER.map(([when, places]) => <section key={when}><h2 className="tag soft">{when}</h2>{places.filter((p) => p !== on).map((p) => <About key={p} on={p} />)}</section>)}
        <p className="quiet">Still stuck? Write to <a href={`mailto:${MAIL}`}>{MAIL}</a>.</p>
        {!on && fresh && <form action={skipGuide} className="out"><button className="small">I&apos;ll find my own way</button></form>}
      </section>
    </>
  );
}
