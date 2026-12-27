"use server";
import { revalidatePath } from "next/cache";
import { query } from "@/lib/db";
import * as news from "@/lib/news";
import { me } from "@/lib/session";

export async function readAll(until: number) { const p = await me(); if (p && Number.isFinite(until)) await news.readAll(query, p.id, until); revalidatePath("/", "layout"); }
export async function readOne(key: string) { const p = await me(); if (p) await news.readOne(query, p.id, String(key).slice(0, 200)); revalidatePath("/", "layout"); }
