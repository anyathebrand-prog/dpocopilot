"use server";
import { q } from "./db";
import { getUser } from "./auth";

/** Records that the signed-in user finished or skipped the guided tour, so it doesn't start by itself again. */
export async function finishTour() {
  const u = await getUser();
  if (u) await q("update users set tour_seen_at = now() where id = $1 and tour_seen_at is null", [u.id]);
}
