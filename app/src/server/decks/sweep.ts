import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { DECK_TYPE, getDeck } from "./store";
import { reconcileDeck } from "./recovery";
import { legacyDeckLayoutError, legacyDeckRetry } from "./retry";

/** Adopt presentations created before durable deliveries, even with all tabs closed. */
export async function recoverDeckQueue() {
  const db = createServiceClient();
  let cursor: string | undefined;
  for (;;) {
    let query = db.from("jobs").select("id,family_id,state:deck_card->>state,error:deck_card->>error,video:deck_card->video->>state,youtube:deck_card->youtube->>state")
      .eq("type", DECK_TYPE).in("deck_card->>state", ["processing", "error", "ready"]).order("id").limit(50);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query.returns<{ id: string; family_id: string; state: string; error: string; video: string | null; youtube: string | null }[]>();
    if (error) throw new Error("Presentation queue recovery lookup failed");
    for (const row of data) {
      // D-244: a ready deck whose YouTube upload waits (pending) is recovered too: its delivery can be
      // lost (a restarted EN course module sat queued with nothing to wake it).
      if (row.state === "ready" && row.video && row.video !== "pending" && row.youtube !== "pending") continue;
      if (row.state === "error" && !legacyDeckRetry(row.error) && !legacyDeckLayoutError(row.error)) continue;
      try {
        const deck = await getDeck(row.family_id, row.id);
        if (deck) await reconcileDeck(row.family_id, row.id, deck);
      } catch { console.warn("Presentation reconciliation deferred", row.id); }
    }
    if (data.length < 50) break;
    cursor = data[data.length - 1]!.id;
  }
  if (new Date().getUTCMinutes() < 5) await recoverWaitingShorts();
}

/** D-246: a finished deck whose Short still waits for YouTube (for example after its upload retries
 * ran out on the channel's daily limit) has no delivery left to wake it. Checked once an hour, since
 * the Short's state lives in the full payload and not in deck_card. */
export async function recoverWaitingShorts() {
  const db = createServiceClient();
  let cursor: string | undefined;
  for (;;) {
    let query = db.from("jobs").select("id,family_id")
      .eq("type", DECK_TYPE).eq("deck_card->>state", "ready").eq("payload->short->>state", "ready")
      .eq("payload->short->youtube->>state", "pending").order("id").limit(50);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query.returns<{ id: string; family_id: string }[]>();
    if (error) throw new Error("Short recovery lookup failed");
    for (const row of data) {
      try {
        const deck = await getDeck(row.family_id, row.id);
        if (deck) await reconcileDeck(row.family_id, row.id, deck);
      } catch { console.warn("Short reconciliation deferred", row.id); }
    }
    if (data.length < 50) return;
    cursor = data[data.length - 1]!.id;
  }
}
