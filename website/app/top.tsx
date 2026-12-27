import Link from "@/app/link";
import { Go } from "./go";
import { GUIDE, NEWS, PLACES, type Place } from "./art";
import { query } from "@/lib/db";
import { freshNews } from "@/lib/news";
import { inbox, me } from "@/lib/session";

export async function Top({ on }: { on?: Place | "guide" | "news" | "admin" }) {
  const person = await me(), [{ asks }, fresh] = await Promise.all([inbox(), person ? freshNews(query, person.id, person) : 0]);
  return (
    <header>
      <nav data-cursor="" aria-label="Pages">{Object.entries({ ...PLACES, guide: GUIDE }).map(([key, p]) => (
        <Go key={key} href={p.href} aria-current={on === key ? "page" : undefined}>{p.name}{key === "friends" && asks > 0 && <i aria-label={`, ${asks} waiting`}>{asks}</i>}</Go>
      ))}{person?.admin && <Link href="/admin" aria-current={on === "admin" ? "page" : undefined}>Admin</Link>}</nav>
      {person && <nav className="bell" data-cursor="" aria-label={NEWS.name}><Go href={NEWS.href} title={NEWS.name} aria-label={fresh ? `${NEWS.name}, ${fresh} new` : NEWS.name} aria-current={on === "news" ? "page" : undefined}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0" /></svg>{fresh > 0 && <i>{fresh > 99 ? "99+" : fresh}</i>}
      </Go></nav>}
    </header>
  );
}
