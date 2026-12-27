import Image from "next/image";
import Link from "@/app/link";
import { GUIDE, NEWS, PLACES, type Place } from "./art";
import { Top } from "./top";

// Pictures ask for 60vw everywhere: a computer shows them that wide, and on a phone, whose screen is so fine, paint strokes look the same at half the download.
// The top of each page: a strip of its painting, with the menu and heading over it. Without "on" it's the guide. "menu" is for a page that borrows another one's painting.
export function Hero({ on, menu = on ?? "guide", bare, help = !bare && Boolean(on) && on !== "news", children }: { on?: Place | "news"; menu?: React.ComponentProps<typeof Top>["on"]; bare?: boolean; help?: boolean; children: React.ReactNode }) {
  const p = on === "news" ? NEWS : on ? PLACES[on] : GUIDE;
  return <div className="hero on-art" data-cursor={p.words}><Image className="art" src={p.src} alt="" fill sizes="60vw" placeholder="blur" priority style={{ objectPosition: p.top }} />{bare ? <span /> : <Top on={menu} />}<div>{children}{help && <Link className="help" href={`/guide?on=${on}`} prefetch={false}>How this works</Link>}</div></div>;
}
// Signing in and joining: the pink cloud, with the form on a card.
export function Door({ children }: { children: React.ReactNode }) {
  const p = PLACES.study;
  return <div className="door"><Image className="art" src={p.src} alt="" fill sizes="60vw" placeholder="blur" priority style={{ objectPosition: "55% 45%" }} /><section className="narrow">{children}</section><p className="credit">{p.by}</p></div>;
}
