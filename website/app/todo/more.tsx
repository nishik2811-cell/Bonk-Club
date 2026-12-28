"use client";
import { useRouter } from "next/navigation";
import { Children, useState, useTransition } from "react";

// The first few of a list that's all here already, and the rest a few at a time. The very last one comes with the ones before it.
export function More({ first, children }: { first: number; children: React.ReactNode }) {
  const all = Children.toArray(children), [n, set] = useState(first);
  return <>{all.slice(0, n)}{n < all.length && <button type="button" className="small more-days" onClick={() => set(n + first >= all.length - 1 ? all.length : n + first)}>Show more</button>}</>;
}
// Older days are only looked up when asked for.
export function MoreOld({ next }: { next: number }) {
  const router = useRouter(), [busy, go] = useTransition();
  return <button type="button" className="small more-days" disabled={busy} onClick={() => go(() => router.replace(`/todo?older=${next}`, { scroll: false }))}>{busy ? "Loading…" : "Show more"}</button>;
}
