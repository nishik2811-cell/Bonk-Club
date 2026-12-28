import Link from "@/app/link";
import { dayFor, isLate, shortDay, untilText, type Local } from "@/lib/days";

// Says which day it is for them, and exactly when the next one starts.
export function NewDay({ person }: { person: Exclude<Local, string> }) {
  const late = isLate(person);
  return <p className="new-day">{late && "It's past midnight, but "}{late ? "today is still " : "Today is "}<b>{shortDay(dayFor(person))}</b>, until <b>{untilText(person)}</b>. <Link href="/profile#day-ends">Change</Link></p>;
}
