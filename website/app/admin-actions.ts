"use server";
import { revalidatePath } from "next/cache";
import { ban, cleanPlans, plansFor, plansForAll, unban } from "@/lib/admin";
import { removeBot, restBot, saveBot } from "@/lib/bots";
import { query } from "@/lib/db";
import { me, wakeNow } from "@/lib/session";

const text = (f: FormData, key: string) => { const v = f.get(key); return typeof v === "string" ? v : ""; };
const idOf = (f: FormData) => (/^\d{1,18}$/.test(text(f, "id")) ? text(f, "id") : "0");
// Each of these checks again, in the database, that it's really the admin asking.
export async function setBan(f: FormData) {
  const p = await me(); if (!p?.admin) return;
  await (text(f, "on") ? ban : unban)(query, p.id, idOf(f));
  revalidatePath("/", "layout");
}
export async function setPlans(f: FormData) {
  const p = await me(), n = cleanPlans(text(f, "plans")); if (!p?.admin || n === undefined) return;
  await (f.has("id") ? plansFor(query, p.id, idOf(f), n) : plansForAll(query, p.id, n));
  revalidatePath("/", "layout");
}

// ---- the study bots
export type BotState = { error?: string; saved?: number } | undefined;
export async function editBot(was: BotState, f: FormData): Promise<BotState> {
  const p = await me(); if (!p?.admin) return { error: "Only the admin can do this." };
  const error = await saveBot(query, p.id, f.has("id") ? idOf(f) : null, { name: text(f, "name"), goal: text(f, "goal"), subjects: text(f, "subjects"), much: text(f, "much"), when: f.getAll("when").map(String), hits: f.has("hits") });
  if (error) return { error, saved: was?.saved }; // the empty form starts over when "saved" changes
  if (!f.has("id")) await wakeNow();
  revalidatePath("/", "layout");
  return { saved: Date.now() };
}
export async function botRest(f: FormData) { const p = await me(); if (!p?.admin) return; await restBot(query, p.id, idOf(f), Boolean(text(f, "on"))); revalidatePath("/", "layout"); }
export async function botGone(f: FormData) { const p = await me(); if (!p?.admin) return; await removeBot(query, p.id, idOf(f)); revalidatePath("/", "layout"); }
