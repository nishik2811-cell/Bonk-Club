"use client";
import Link from "@/app/link";
import { readOne } from "./actions";

// Opening one is reading it. The rest stay new until Read all.
export function Item({ id, url, fresh, children }: { id: string; url: string; fresh: boolean; children: React.ReactNode }) {
  const read = () => { if (fresh) readOne(id).catch(() => {}); };
  return url.startsWith("/") ? <Link href={url} onClick={read}>{children}</Link> : <a href={url} target="_blank" rel="noopener noreferrer" onClick={read}>{children}<span className="sr"> (opens Classroom)</span></a>;
}
