import { after } from "next/server";
import { checkClassroom, hideAll, hideWork, showWork } from "./classroom-actions";
import { CheckButton } from "./classroom-ui";
import type { Person } from "@/lib/auth";
import { zoneOf, type Local } from "@/lib/days";
import { dueShown, dueText, hiddenWork, homeworkOf, isPost, isStale, linkOf, sync, type Homework } from "@/lib/classroom";
import { query } from "@/lib/db";
import { TROUBLE } from "@/lib/named";
import { googleReady } from "@/lib/google";

const SAID: Record<string, string> = {
  unticked: "Classroom needs at least two boxes ticked: your classes and your course work. Try once more.",
  stopped: "Google didn't connect it. If it said your college doesn't allow it, only your college can change that.",
};
const Connect = ({ again }: { again?: boolean }) => <form action="/auth/classroom" method="post"><button className="small">{again ? "Connect again" : "Connect Classroom"}</button></form>;

// Unsubmitted work with a due date, only ever for the person it belongs to.
export async function Classroom({ person, said }: { person: Person; said?: string }) {
  const link = await linkOf(query, person.id);
  if (!link) {
    if (!googleReady()) return person.runs_group ? <p className="quiet">Google Classroom can show up here once the site has its Google keys. Only you see this note.</p> : null;
    return <section className="connect"><div><b>See what&apos;s due</b><small>Connect Google Classroom with your college account. It can only read, and only you see it.</small>{said && SAID[said] && <p className="problem" role="alert">{SAID[said]}</p>}</div><Connect /></section>;
  }
  if (await isStale(query, person.id)) after(() => sync(query, person.id));
  const [work, hidden] = await Promise.all([homeworkOf(query, person.id), hiddenWork(query, person.id)]);
  return (
    <section>
      <h2 className="big">Assignments{work.length > 0 && <small>{work.length} left to hand in</small>}</h2>
      {link.expired && <div className="connect"><div><b>Classroom needs connecting again</b><small>Google ends the connection now and then. This list may be out of date.</small></div><Connect again /></div>}
      {link.problem && !link.expired && <div className="connect"><div><b>Classroom couldn&apos;t be read</b><small>{TROUBLE[link.problem]}{work.length > 0 && " This list may be out of date."}</small></div>{link.problem === "blocked" && <Connect again />}</div>}
      {!work.length && !link.problem && !link.expired && <p>Nothing left to hand in.</p>}
      <Assignments work={work} zone={person} />
      {hidden > 0 && <form action={showWork} className="linked"><small>{hidden} hidden here. {hidden === 1 ? "It's" : "They're"} still in Classroom.</small><button className="plain">Show again</button></form>}
      {!link.expired && <form action={checkClassroom} className="linked"><small>{link.checked ? `Checked ${new Intl.DateTimeFormat("en-GB", { timeZone: person.time_zone, hour: "2-digit", minute: "2-digit" }).format(link.checked)}` : "Checking…"}</small><CheckButton /></form>}
    </section>
  );
}
const HideAll = ({ late, n }: { late: boolean; n: number }) => <form className="hide-all" action={hideAll.bind(null, late)}><button className="plain">Hide all {n}</button></form>;
function Work({ of, zone, now }: { of: Homework[]; zone: Local; now: number }) {
  const when = (w: Homework) => (w.due !== null ? dueText(dueShown(w.due, zone), now, zone) : w.posted && `Given ${new Intl.DateTimeFormat("en-GB", { timeZone: zoneOf(zone), day: "numeric", month: "short" }).format(w.posted)}`);
  return <ul className="homework">{of.map((w) => <li key={w.id} className={w.due !== null && w.due < now ? "late" : undefined}><div>{w.link ? <a href={w.link} target="_blank" rel="noopener noreferrer">{w.title}<span className="sr"> (opens Classroom)</span></a> : <b>{w.title}</b>}<small>{w.course}</small></div><span>{when(w)}</span><form action={hideWork.bind(null, w.id)}><button className="plain">{isPost(w) ? "Done" : "Hide"}<span className="sr"> {w.title}</span></button></form></li>)}</ul>;
}
// One kind of work: the first few in plain sight, and the rest folded under them.
function Group({ name, of, zone, now, late, most = 3, children }: { name: string; of: Homework[]; zone: Local; now: number; late?: boolean; most?: number; children?: React.ReactNode }) {
  if (!of.length) return null;
  const more = of.slice(most);
  return <section className="work"><h3 className={late ? "late" : undefined}>{name} <span>{of.length}</span></h3>{children}<Work of={of.slice(0, most)} zone={zone} now={now} />{more.length > 0 && <details><summary>{more.length} more</summary><Work of={more} zone={zone} now={now} /></details>}{late !== undefined && of.length > 1 && <HideAll late={late} n={of.length} />}</section>;
}
// Everything not handed in, sorted: what's coming, what has no date, and what's late. It's on Today and beside the to-do list.
export function Assignments({ work, zone }: { work: Homework[]; zone: Local }) {
  const now = Date.now(), has = work.filter((w) => w.due !== null), none = work.filter((w) => w.due === null);
  return (
    <>
      <Group name="Upcoming" of={has.filter((w) => w.due! >= now)} zone={zone} now={now} most={5} />
      <Group name="Left to do, no due date" of={none} zone={zone} now={now} late={false}>{none.some(isPost) && <p className="quiet"><small>Some were only posted as a file, so Classroom can&apos;t tell when you&apos;ve finished them. Press Done when you have.</small></p>}</Group>
      <Group name="Missed" of={has.filter((w) => w.due! < now).reverse()} zone={zone} now={now} late />
    </>
  );
}
