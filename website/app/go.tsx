"use client";
import Image, { getImageProps } from "next/image";
import Link, { useLinkStatus } from "next/link";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GUIDE, NEWS, PLACES } from "./art";

const painting = (href: unknown) => { const p = [...Object.values(PLACES), GUIDE, NEWS].find((p) => p.href === href)!; return { src: p.src, alt: "", fill: true, sizes: "(max-width: 760px) 100vw, 60vw", style: { objectPosition: p.top } }; }; // the same size as in hero.tsx, so it's only fetched once

// A link in the menu. Its page is fetched whole once the mouse rests on it, so it's usually there by the click. If it isn't, its painting shows at once.
// Only then: every page asked for wakes the server up, and going along the menu to the last one used to ask for all ten.
export function Go(p: React.ComponentProps<typeof Link>) {
  const [near, setNear] = useState(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const paint = () => { const { props } = getImageProps(painting(p.href)), i = new window.Image(); i.sizes = props.sizes!; i.srcset = props.srcSet!; };
  const soon = () => { timer.current = setTimeout(() => { setNear(true); paint(); }, 130); }, not = () => { clearTimeout(timer.current); setNear(false); }; // or it would be fetched again at every refresh
  return <Link {...p} prefetch={near} onMouseEnter={soon} onMouseLeave={not} onFocus={soon} onBlur={not} onTouchStart={() => { setNear(true); paint(); }}>{p.children}<Going href={p.href} /></Link>;
}
function Going({ href }: { href: unknown }) {
  const { pending } = useLinkStatus(), top = pending && document.querySelector(".hero");
  return pending ? <><span className="going" />{top && createPortal(<span className="soon" aria-hidden="true"><Image className="art" {...painting(href)} placeholder="blur" loading="eager" /><i /></span>, top)}</> : null;
}
