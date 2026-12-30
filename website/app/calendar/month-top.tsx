"use client";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import Link from "../link";
import { addMonths } from "@/lib/days";

const name = (month: string) => new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(month + "T12:00:00Z"));
const BACK = 12, AHEAD = 24;

// The month, as a list to pick from, and the arrows. It changes at once, so pressing an arrow four times quickly goes four months on.
export function MonthTop({ month, today }: { month: string; today: string }) {
  const [shown, show] = useOptimistic(month), router = useRouter(), now = addMonths(today, 0);
  const months = [...new Set([...Array.from({ length: BACK + AHEAD + 1 }, (_, i) => addMonths(today, i - BACK)), shown])].sort();
  const to = (m: string) => `/calendar?day=${m}`, go = (m: string, where = to(m)) => startTransition(() => { show(m); router.push(where, { scroll: false }); });
  const press = (m: string, where?: string) => ({ onNavigate: (e: { preventDefault: () => void }) => { e.preventDefault(); go(m, where); } }), before = addMonths(shown, -1), after = addMonths(shown, 1);
  return (
    <div className="month-top" id="month">
      <h2><span aria-hidden="true">{name(shown)}</span><select aria-label="Month" value={shown} onChange={(e) => go(e.target.value)}>{months.map((m) => <option key={m} value={m}>{name(m)}</option>)}</select></h2>
      <nav aria-label="Months"><Link href={to(before)} {...press(before)} aria-label="The month before">←</Link><Link href="/calendar" {...press(now, "/calendar")}>Today</Link><Link href={to(after)} {...press(after)} aria-label="The month after">→</Link></nav>
    </div>
  );
}
