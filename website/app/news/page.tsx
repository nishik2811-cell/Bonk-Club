import { redirect } from "next/navigation";
import { Hero } from "../hero";
import { readAll } from "./actions";
import { Item } from "./item";
import { query } from "@/lib/db";
import { newsOf, type News } from "@/lib/news";
import { me } from "@/lib/session";

export default async function Page() {
  const person = await me();
  if (!person) redirect("/sign-in");
  const now = Date.now(), all = await newsOf(query, person.id, person), zone = person.time_zone;
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short" });
  const ago = (at: number) => { const m = Math.max(0, Math.floor((now - at) / 60e3)); return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : day.format(at); };
  const answer = all.filter((n) => n.answer), rest = all.filter((n) => !n.answer), fresh = rest.filter((n) => n.fresh), old = rest.filter((n) => !n.fresh), count = all.filter((n) => n.fresh).length;
  const List = ({ name, of }: { name: string; of: News[] }) => of.length > 0 && <><h2 className="tag soft">{name}</h2><ul className="homework news">{of.map((n) => <li key={n.key}><div><Item id={n.key} url={n.url} fresh={n.fresh}>{n.title}{n.note && <small>{n.note}</small>}</Item></div><span>{ago(n.at)}</span></li>)}</ul></>;
  return (
    <>
      <Hero on="news"><p className="tag">Notifications</p><h1>{count ? `${count} new` : "All caught up"}</h1></Hero>
      <section className="page">
        {count > 0 && <form className="hide-all" action={readAll.bind(null, now)}><button className="small">Read all</button></form>}
        <List name="Needs an answer" of={answer} />
        <List name="New" of={fresh} />
        <List name="Earlier" of={old} />
        {!all.length && <p>Nothing in the last two weeks. Friend requests, hits, assignments, exams and badges show up here.</p>}
      </section>
    </>
  );
}
