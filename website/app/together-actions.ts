"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { dayFor } from "@/lib/days";
import { query } from "@/lib/db";
import { endGuide } from "@/lib/guide";
import { share } from "@/lib/profile";
import { tell } from "@/lib/push";
import { stir } from "@/lib/quiet";
import { isQuiet, recap, sawRecap } from "@/lib/recap";
import { me } from "@/lib/session";
import * as together from "@/lib/together";

async function who() { const p = await me(); if (!p) redirect("/sign-in"); return p; }
const idOf = (s: unknown) => (typeof s === "string" && /^\d{1,18}$/.test(s) ? s : "0");
const fresh = () => revalidatePath("/", "layout");

// Whether it worked: they may have stopped in the meantime.
export async function joinFriend(id: string) {
  const p = await who(), ok = await together.join(query, p.id, dayFor(p.time_zone), idOf(id));
  await stir(p.id);
  fresh();
  return ok;
}
export async function callFriend(id: string) {
  const p = await who(), told = await together.call(query, p.id, [idOf(id)]);
  after(() => Promise.all(told.map((them) => tell(query, them, { title: `${p.name} wants to focus with you`, body: "Tap to join their timer.", url: "/study", tag: `call-${p.id}` }))));
  fresh();
}
export async function notNow(id: string) { await together.notNow(query, (await who()).id, idOf(id)); fresh(); }

export async function openedRecap() { const p = await who(); await sawRecap(query, p.id, dayFor(p.time_zone)); } // no refresh: it would close what they're looking at
// The numbers are worked out again here and never come from the page, so a shared week is always a real one.
export async function shareRecap() {
  const p = await who(), week = await recap(query, p.id, p.time_zone), ok = !isQuiet(week) && (await share(query, p.id, { kind: "week", title: "My week", week }, ""));
  fresh();
  return ok;
}
export async function skipGuide() { await endGuide(query, (await who()).id); fresh(); redirect("/"); }
