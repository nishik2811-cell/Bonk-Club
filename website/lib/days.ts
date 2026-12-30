// A day here ends at 4am where the person lives, or at the hour they chose, so studying at 1am still counts for the evening before.
// Days are plain "2026-12-25" text everywhere, which can't drift between time zones.
export const DAY_ENDS_AT = 4, LATEST_END = 12; // no later than noon: the hours before it belong to the day before

export type Local = string | { time_zone: string; day_ends: number }; // a time zone alone means 4am
export const zoneOf = (l: Local) => (typeof l === "string" ? l : l.time_zone);
export const hourText = (h: number) => (h === 0 ? "midnight" : h === 12 ? "noon" : `${h}am`);
export function dayFor(local: Local, now = new Date()) {
  const timeZone = zoneOf(local), ends = typeof local === "string" ? DAY_ENDS_AT : local.day_ends;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  return Number(get("hour")) < ends ? addDays(date, -1) : date; // read off the local clock, so clock changes don't matter
}
// After midnight, while it's still the day before for them.
export const isLate = (p: Exclude<Local, string>, now = new Date()) => dayFor(p, now) !== dayFor({ ...p, day_ends: 0 }, now);
// The moment their day is over, with its date: "4am on Tue, Dec 29".
export const untilText = (p: Exclude<Local, string>, now = new Date()) => (p.day_ends ? `${hourText(p.day_ends)} on ${shortDay(addDays(dayFor(p, now), 1))}` : "midnight");
export function addDays(day: string, n: number) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// The first day of the month that's this many months from the one "day" is in.
export const addMonths = (day: string, n: number) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
export const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const weekday = (day: string) => (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7; // Monday is 0
export const shortDay = (day: string) => new Intl.DateTimeFormat("en", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z"));
export const EVERY_DAY = 127;
export function daysText(mask: number) {
  if (mask === EVERY_DAY) return "Every day";
  if (mask === 31) return "Weekdays";
  if (mask === 96) return "Weekends";
  return WEEKDAYS.filter((_, i) => mask & (1 << i)).map((d) => d.slice(0, 3)).join(", ");
}
// To-dos on several days in a row are kept as every day "until" the last one.
type Days = { days: number; from: string | null; until: string | null };
export const isSpan = (t: Pick<Days, "days" | "until">) => t.days === EVERY_DAY && t.until !== null;
export const daysOf = (t: Days) => (isSpan(t) ? `${shortDay(t.from!)} to ${shortDay(t.until!)}` : t.days ? daysText(t.days) : "");
export const REMINDERS: [number, string][] = [[0, "At that time"], [10, "10 min before"], [30, "30 min before"], [60, "1 hour before"], [1440, "The day before"]];
export function minutesText(m: number) {
  const h = Math.floor(m / 60), r = m % 60;
  const min = `${r}\u00a0min`; // all of it stays on one line
  return h ? (r ? `${h}h\u00a0${min}` : `${h}h`) : min;
}
// Its time, with the real date when that's past midnight.
export const timeOf = (t: { day: string | null; at: string | null; ends: string | null; night: boolean }) => t.at && `${t.at}${t.ends ? `–${t.ends}` : ""}${t.night && t.day ? ` on ${shortDay(addDays(t.day, 1))}` : ""}`;
