import Link from "@/app/link";
import { notFound } from "next/navigation";
import { Hero } from "../hero";
import { Daily } from "../week/charts";
import { Ban, BotForm, BotWays, Plans } from "./admin-ui";
import { members, MOST_ALLOWED, MOST_SHOWN, stats } from "@/lib/admin";
import { allBots, MOST_BOTS, MUCH, WHEN } from "@/lib/bots";
import { dayFor, minutesText } from "@/lib/days";
import { query } from "@/lib/db";
import { PLANS } from "@/lib/plan";
import { me } from "@/lib/session";

const date = (d: string, how: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...how });
const Row = ({ of }: { of: [string, string | number][] }) => <dl className="numbers">{of.map(([name, n]) => <div key={name}><dt>{name}</dt><dd>{typeof n === "number" ? n.toLocaleString("en") : n}</dd></div>)}</dl>;

// To anyone else this page doesn't exist.
export default async function Admin({ searchParams }: { searchParams: Promise<{ find?: string }> }) {
  const person = await me();
  if (!person?.admin) notFound();
  const { find: typed } = await searchParams, find = typeof typed === "string" ? typed.trim().slice(0, 80) : "", today = dayFor(person);
  const picks = { when: Object.entries(WHEN), much: Object.entries(MUCH).map(([k, m]): [string, string] => [k, m.says]) };
  const [s, people, [all], bots] = await Promise.all([stats(query), members(query, find), query<{ plans: number | null }>("select plans from site"), allBots(query)]), usual = all?.plans ?? PLANS;
  return (
    <>
      <Hero on="profile" menu="admin" help={false}><p className="tag">Only you can open this</p><h1>Admin</h1></Hero>
      <section className="page">
        <Row of={[["People", s.people], ["New this week", s.fresh], ["Here today", s.today], ["Here this week", s.week]]} />
        <h2 className="tag soft">Everyone&apos;s focus time</h2>
        <p className="quiet">{minutesText(s.minutes_week)} in the last 7 days, {minutesText(s.minutes)} in all.</p>
        <Daily days={s.days.map((d) => ({ long: date(d.day, { weekday: "short", day: "numeric", month: "short" }), short: date(d.day) }))} you={{ name: "Everyone", values: s.days.map((d) => d.minutes) }} them={null} />
        <h2 className="tag soft">What gets used</h2>
        <Row of={[["Plans, 30 days", s.plans], ["Planner messages", s.chats], ["Groups", s.groups], ["Hits", s.hits]]} />
        <Row of={[["Desk Cats", s.cats], ["Classrooms", s.classrooms], ["Banned", s.banned]]} />
        <h2 className="tag soft">Plans for everyone</h2>
        <Plans label="New plans in 30 days" now={usual} usual={PLANS} most={MOST_ALLOWED} />
        <p className="quiet">Everyone gets this many unless you give them their own number below. A plan uses 3 to 6 web searches, and Tavily&apos;s free ones are shared by the whole site.</p>
        <h2 className="tag soft">Study bots</h2>
        <p className="quiet">They keep the site from feeling empty. A resting one is off everyone&apos;s lists until you wake it.</p>
        {bots.length > 0 && <ul className="everyone">{bots.map((b) => (
          <li key={b.id}><details><summary><b>{b.name}</b><small>@{b.username}</small><small>{b.resting ? "Resting" : `${minutesText(b.minutes)} in 7 days`}</small></summary>
            <p className="quiet">{b.friends} {b.friends === 1 ? "friend" : "friends"} · {b.groups} {b.groups === 1 ? "group" : "groups"}</p>
            <BotForm bot={b} {...picks} /><BotWays bot={b} />
          </details></li>))}</ul>}
        {bots.length < MOST_BOTS ? <details className="add"><summary>Add a bot</summary><BotForm {...picks} /></details> : <p className="quiet">{MOST_BOTS} bots is the most, so they all fit in one group with someone.</p>}
        <h2 className="tag soft">People</h2>
        <form className="allow" action="/admin"><label><span>Find someone</span><input type="search" name="find" defaultValue={find} placeholder="Name, username or email" /></label><button className="small">Find</button></form>
        {find && <p className="quiet"><Link href="/admin">Show everyone</Link></p>}
        {people.length ? <ul className="everyone">{people.map((p) => (
          <li key={p.id}><details><summary><b>{p.name}</b><small>@{p.username}</small><small>{p.banned ? "Banned" : p.seen === today ? "Here today" : p.seen ? `Last here ${date(p.seen)}` : "Not seen yet"}</small></summary>
            <p className="quiet">{p.email} · joined {date(p.joined, { day: "numeric", month: "short", year: "numeric" })} · {p.made} of {p.most} new plans used</p>
            <Plans id={p.id} label="Their own number of plans" now={p.own} usual={p.most} most={MOST_ALLOWED} />
            {p.safe ? <p className="quiet">This account runs the site, so it can&apos;t be banned.</p> : <Ban id={p.id} name={p.name} banned={p.banned} />}
          </details></li>))}</ul> : <p>Nobody by that name.</p>}
        {people.length === MOST_SHOWN && <p className="quiet">These are the {MOST_SHOWN} who were here last. Search to find anyone else.</p>}
        <p className="quiet">You see numbers here, never anyone&apos;s goals, plans or chats.</p>
      </section>
    </>
  );
}
