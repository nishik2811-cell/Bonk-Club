"use client";
import { useRouter } from "next/navigation";
import { Children, useEffect, useRef, useState, useTransition } from "react";

// Both buttons. Folding up takes a lot away above them, so the page follows them there.
function Buttons({ more, less, busy, size }: { more?: () => void; less?: () => void; busy?: boolean; size: number }) {
  const box = useRef<HTMLDivElement>(null), was = useRef(size);
  useEffect(() => { if (size < was.current) box.current?.scrollIntoView({ block: "center" }); was.current = size; }, [size]);
  return <div className="more-days" ref={box}>{more && <button type="button" className="small" disabled={busy} onClick={more}>{busy ? "Loading…" : "Show more"}</button>}{less && <button type="button" className="small" disabled={busy} onClick={less}>Show less</button>}</div>;
}
// The first few of a list that's all here already, and the rest a few at a time. The very last one comes with the ones before it.
export function More({ first, children }: { first: number; children: React.ReactNode }) {
  const all = Children.toArray(children), [n, set] = useState(first);
  return <>{all.slice(0, n)}<Buttons size={n} more={n < all.length ? () => set(n + first >= all.length - 1 ? all.length : n + first) : undefined} less={n > first ? () => set(first) : undefined} /></>;
}
// Older days are only looked up when asked for.
export function MoreOld({ count, next, less }: { count: number; next?: number; less: boolean }) {
  const router = useRouter(), [busy, go] = useTransition(), show = (to: string) => () => go(() => router.replace(to, { scroll: false }));
  return <Buttons size={count} busy={busy} more={next ? show(`/todo?older=${next}`) : undefined} less={less ? show("/todo") : undefined} />;
}
