import type { Metadata, Viewport } from "next";
import { Inter_Tight, JetBrains_Mono } from "next/font/google";
import { Boot, BOOT } from "./boot";
import { Count } from "./count";
import { Cursor } from "./cursor";
import { Hits } from "./hits";
import { ClockPanel } from "./clock-panel";
import "./globals.css";
import { query } from "@/lib/db";
import { hasNotch } from "@/lib/notch";
import { inbox, me } from "@/lib/session";
import { APP } from "@/lib/site";
import { dayFor, untilText } from "@/lib/days";
import { focusedOn, timerNow } from "@/lib/timer";
import { calling, together } from "@/lib/together";

const sans = Inter_Tight({ subsets: ["latin"], variable: "--sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--mono" });

export const metadata: Metadata = { title: APP, description: "Study with your friends and keep each other on track.", robots: { index: false } };
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#e6e1df" }, { media: "(prefers-color-scheme: dark)", color: "#0d0705" }] };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const person = await me(), [clock, notch, focused] = person ? await Promise.all([timerNow(query, person.id), hasNotch(query, person.id), focusedOn(query, person.id, dayFor(person))]) : [{ timer: null, now: 0 }, false, 0];
  const [calls, mates] = person ? await Promise.all([calling(query, person.id, clock.timer), together(query, person.id, clock.timer)]) : [[], undefined];
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${mono.variable}`} data-break={clock.timer?.state === "break" || undefined}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
        <Boot />
        <ClockPanel timer={clock.timer} now={clock.now} signedIn={Boolean(person)} notch={notch} calls={calls} mates={mates} ends={person ? untilText(person) : undefined} focused={focused} />
        <main className="panel">{children}</main>
        {person && <Hits waiting={(await inbox()).hits} />}
        <Cursor />
        <Count />
        {/* Only with "npm run dev": this copy has its own data, and Desk Cat's time goes to the live site. */}
        {process.env.NODE_ENV === "development" && <a className="test-copy" href="https://bonk-club.vercel.app">Test copy · open the live site</a>}
      </body>
    </html>
  );
}
