import { minutesText, WEEKDAYS } from "@/lib/days";
import type { Shown } from "@/lib/recap";

const short = (day: string) => new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z"));
// A week on one card: the hours big, a bar for each day, then the rest in a line each. In a friend's story and at the end of your own recap.
export function WeekCard({ week: w }: { week: Shown }) {
  const most = Math.max(1, ...w.daily), hit = [...w.hit.map((h) => `${h.name}${h.n > 1 ? ` ×${h.n}` : ""}`), ...(w.others ? [`${w.others} ${w.hit.length ? "more" : w.others === 1 ? "friend" : "friends"}`] : [])];
  return (
    <div className="week-card">
      <small>{w.minutes ? "Focused" : "Finished"}, {short(w.from)} to {short(w.to)}</small>
      <h2 className="huge">{w.minutes ? minutesText(w.minutes) : `${w.full} of ${w.set} days`}</h2>
      {w.minutes > 0 && <ol className="bars">{w.daily.map((m, i) => <li key={i}><i style={{ height: `${(m / most) * 100}%` }} /><span aria-hidden="true">{WEEKDAYS[i][0]}</span><span className="sr">{WEEKDAYS[i]}: {minutesText(m)}</span></li>)}</ol>}
      <dl>
        {w.set > 0 && w.minutes > 0 && <div><dt>Days finished</dt><dd>{w.full} of {w.set}</dd></div>}
        {w.streak > 1 && <div><dt>Streak</dt><dd>{w.streak} days</dd></div>}
        {hit.length > 0 && <div><dt>Bonked</dt><dd>{hit.join(", ")}</dd></div>}
        {w.took > 0 && <div><dt>Got bonked</dt><dd>{w.took === 1 ? "Once" : `${w.took} times`}</dd></div>}
      </dl>
    </div>
  );
}
