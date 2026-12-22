import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { forFamily } from "@/server/db/family-scope";
import { enqueueJob } from "@/server/jobs/runner";
import { kickDeck } from "./kick";
import { WORK_TYPE, updateDeck } from "./store";
import { legacyDeckLayoutError, legacyDeckRetry } from "./retry";
interface WorkState {
  status: string;
  run_after: string;
  locked_until: string | null;
  last_error: string | null;
}
/** Used by the scheduler and for immediate adoption of legacy decks on first visit. */
export async function reconcileDeck(family: string, id: string, deck: NarratedDeck) {
  const key = `${WORK_TYPE}:${id}`;
  if (deck.state === "ready") {
    // ADR-049: decks finished before server video existed get one automatically (no AI cost).
    // ADR-054: a queued YouTube upload is recovered the same way as the video.
    if (deck.video && deck.video.state !== "pending" && deck.youtube?.state !== "pending") {
      // D-246: a Short waiting for YouTube gets a new job only when nothing is queued for it; an
      // existing job is only re-delivered (kickDeck keeps its run_after, so a retry time is never cut short).
      if (deck.short?.state !== "ready" || deck.short.youtube?.state !== "pending") return deck;
      const { data: job } = await forFamily(family).select("jobs", "status")
        .eq("type", WORK_TYPE).eq("dedupe_key", key).order("created_at", { ascending: false }).limit(1).maybeSingle<{ status: string }>();
      if (!job || (job.status !== "queued" && job.status !== "running")) await enqueueJob(family, WORK_TYPE, { deckId: id }, { dedupeKey: key, maxAttempts: 2 });
      await kickDeck(family, id);
      return deck;
    }
    if (!deck.video) deck = await updateDeck(family, id, deck, { video: { state: "pending" } });
    await enqueueJob(family, WORK_TYPE, { deckId: id }, { dedupeKey: key, maxAttempts: 2 });
    await kickDeck(family, id);
    return deck;
  }
  if (deck.state === "error") {
    const savedPlan = deck.generated?.plan;
    const needsLayoutUpgrade = legacyDeckLayoutError(deck.error)
      && !deck.generated?.pptxReady && !!savedPlan?.slides.length
      && (deck.generated?.layoutOnly || savedPlan.slides.every(slide => slide.visualType !== undefined && slide.visual
        && (!["ai", "photo"].includes(slide.visual.kind) || slide.looked)));
    if (!needsLayoutUpgrade && (!legacyDeckRetry(deck.error) || deck.retryPolicyVersion === 1)) return deck;
    deck = await updateDeck(family, id, deck, { state: "processing", error: "", ...(needsLayoutUpgrade ? {} : { retryPolicyVersion: 1 }) });
    await enqueueJob(family, WORK_TYPE, { deckId: id }, { dedupeKey: key, maxAttempts: 2 });
    await kickDeck(family, id);
    return deck;
  }
  const { data: job, error } = await forFamily(family).select("jobs", "status,run_after,locked_until,last_error")
    .eq("type", WORK_TYPE).eq("dedupe_key", key).order("created_at", { ascending: false }).limit(1).maybeSingle<WorkState>();
  if (error) throw new Error("Не вдалося прочитати стан черги озвучення.");
  if (job?.status === "failed" && job.last_error !== "no handler") {
    return updateDeck(family, id, deck, { state: "error", error: job.last_error || "Не вдалося завершити підготовку слайда." });
  }
  if (!job || job.status === "done" || job.status === "failed") {
    await enqueueJob(family, WORK_TYPE, { deckId: id }, { dedupeKey: key, maxAttempts: 2 });
  }
  await kickDeck(family, id);
  return deck;
}
