// The first steps for someone new. Ticked from what they've really done, never by hand.
import type { Query } from "./db.ts";

export type Steps = { goal: boolean; session: boolean; friend: boolean };
export const firstSteps = async (q: Query, me: string) => (await q<Steps>(`select exists (select 1 from goals where user_id = $1) as goal, exists (select 1 from sessions where user_id = $1 and started_at is not null) as session,
  exists (select 1 from friendships where from_id = $1 or (to_id = $1 and accepted_at is not null)) as friend`, [me]))[0]; // asking someone is enough: the answer isn't up to them
export const stepsDone = (s: Steps) => Number(s.goal) + Number(s.session) + Number(s.friend);
// 0: hasn't seen the welcome, 1: has, 2: doesn't want it any more. Everyone from before it existed starts at 2.
export const sawGuide = (q: Query, me: string) => q("update users set guide = 1 where id = $1 and guide = 0", [me]);
export const endGuide = (q: Query, me: string) => q("update users set guide = 2 where id = $1", [me]);
