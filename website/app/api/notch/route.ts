import { personFor } from "@/lib/auth";
import { dayFor } from "@/lib/days";
import { query } from "@/lib/db";
import { tellHits } from "@/lib/friends";
import { isHere, quiet, saveQuiet, stir, toTheHour } from "@/lib/quiet";
import * as timer from "@/lib/timer";
import { hangUp } from "@/lib/together";

// What the notch may do, with its own key and never with the site's cookie.
export async function POST(req: Request) {
  const key = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "", asked = Date.now();
  const asks = await req.json().catch(() => null), what = asks?.do, goal = /^\d{1,18}$/.test(asks?.goal) ? String(asks.goal) : undefined;
  const still = what === "look" && key ? await quiet(key) : null;
  if (still) return Response.json({ now: asked, hits: [], focus: still.focus, before: still.before, today: still.today, timer: null, near: await isHere(still.id) });
  const p = await personFor(query, key, "notch");
  if (!p) return Response.json({ error: "not connected" }, { status: 401 });
  const today = dayFor(p);
  const nothing = what === "goals" && !(await timer.studyGoals(query, p.id, today)).length; // no goal to choose, so Start new just starts
  if (what === "start" || nothing) await timer.startFrom(query, p.id, today, nothing ? "0" : goal);
  else if (what === "pause") await timer.pauseRound(query, p.id);
  else if (what === "resume") await timer.resumeRound(query, p.id);
  else if (what === "end") await timer.endRound(query, p.id);
  else if (what === "stop") await timer.stopRounds(query, p.id);
  else if (what === "next") await timer.nextRound(query, p.id, today);
  else if (what !== "look" && what !== "goals") return Response.json({ error: "unknown" }, { status: 400 });
  if (what === "end" || what === "stop") await hangUp(query, p.id);
  const [{ timer: t, now, lengths }, minutes] = await Promise.all([timer.timerNow(query, p.id), timer.focusedOn(query, p.id, today)]);
  const goals = t ? [] : await timer.studyGoals(query, p.id, today), loose = t ? null : await timer.lastLoose(query, p.id, today), before = loose !== null ? loose || "Focus session" : goals[0]?.studied ? goals[0].subject || goals[0].title : null; // what Resume previous goes back to
  const hits = t?.state === "studying" ? [] : await tellHits(query, p.id); // never in the middle of a round
  if (nothing || (what !== "look" && what !== "goals")) await stir(p.id);
  else if (!t && !hits.length) await saveQuiet(key, p.id, { focus: lengths.focus, before, today: minutes }, asked, toTheHour(p.time_zone));
  return Response.json({ now, near: await isHere(p.id), hits, focus: lengths.focus, before, today: minutes, goals: what === "goals" ? goals.map((g) => ({ id: g.id, title: g.title })) : undefined, timer: t && { state: t.state, subject: t.subject, round: t.round, endsAt: t.endsAt } });
}
