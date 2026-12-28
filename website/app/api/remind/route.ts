import { Queue } from "@vercel/queue";
import { query } from "@/lib/db";
import { fire, type Waiting } from "@/lib/remind";

// Only Vercel's queue calls this, when a reminder is due: see vercel.json.
export const POST = new Queue().handleCallback<Waiting>((m) => fire(query, m), { retry: (_, m) => (m.deliveryCount > 5 ? { acknowledge: true } : { afterSeconds: 20 }) });
