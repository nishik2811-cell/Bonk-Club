import { Fragment } from "react";
import Link from "@/app/link";

// Text from the planner, with the names of their other plans turned into links to them.
export function Linked({ text, plans }: { text: string; plans: { id: string; goal: string }[] }) {
  const names = plans.map((p) => p.goal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length);
  if (!names.length) return text;
  return text.split(new RegExp(`(?<=[“"'‘])(${names.join("|")})(?=[”"'’])`, "i")).map((s, i) => (i % 2 ? <Link key={i} href={`/planner?plan=${plans.find((p) => p.goal.toLowerCase() === s.toLowerCase())!.id}`}>{s}</Link> : <Fragment key={i}>{s}</Fragment>));
}
