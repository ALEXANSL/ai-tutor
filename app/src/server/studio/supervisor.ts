import "server-only";
import { isHeldDeck } from "@/lib/release-gate";
import { backfillShorts } from "@/server/youtube/short-backfill";
import { recheckOldVideoPauses } from "@/server/decks/pause-recheck";
import { createServiceClient } from "@/server/supabase/clients";
import { forFamily } from "@/server/db/family-scope";
import { DECK_TYPE, getDeck, updateDeck } from "@/server/decks/store";
import { NO_ANSWER } from "@/server/decks/retry";
import { recoverDeckQueue } from "@/server/decks/sweep";
import { studioActive, type StudioProject, type StudioState } from "@/lib/studio";
import { restartAttentionItem } from "./attention";
import { readStudioProject, saveStudioProject, STUDIO_PROJECT, STUDIO_STEP } from "./store";
import { requestStudioContinuation } from "./wake";

/**
 * D-210 (Alex 2026-12-17): «агенти мають приймати рішення, а не зупинятись». A supervisor runs every
 * five minutes (Supabase pg_cron → /api/studio/supervise) and does what the parent did by hand:
 * restarts stopped lessons and presentations, wakes steps that nobody picked up, and retries
 * «no money» stops every hour, so work continues by itself once a balance is topped up.
 * Hard stops left to the parent: a lesson's own budget (STUDIO-CAP), a paused lesson, reviewer notes.
 */
const MINUTE = 60_000;
export const SUPERVISOR_MAX_RESTARTS = 4;
/** Waits before restart 1, 2, 3, 4 of the same stopped step. */
const BACKOFF = [1, 5, 15, 60].map(minutes => minutes * MINUTE);
/** Free to retry: a blocked call costs nothing until the money or the key is back. */
const HOURLY = new Set(["STUDIO-AI-FUNDS", "STUDIO-BUDGET", "STUDIO-CONFIG", "STUDIO-AI-AUTH"]);
/** Need a person or a code change: retrying would only spend money. */
const NEVER = new Set(["STUDIO-CAP", "STUDIO-CONTEXT", "STUDIO-AI-REQUEST-SCHEMA"]);
const LOST_STEP = 10 * MINUTE;

export interface SupervisedLesson { state: string; phase: string; cursor: number; updatedAt: string; code?: string; recovery?: StudioProject["autoRecovery"] }
export type SupervisorAction = { act: "restart"; key: string; count: number; reset: boolean } | { act: "wait" | "skip" };

/** Pure decision for one stopped lesson, so the rules are testable. */
export function lessonDecision(lesson: SupervisedLesson, now: number): SupervisorAction {
  if (lesson.state !== "failed") return { act: "skip" };
  const code = lesson.code ?? "STUDIO-PROCESSING";
  if (NEVER.has(code)) return { act: "skip" };
  const key = `${lesson.phase}:${lesson.cursor}`;
  const last = Date.parse(lesson.recovery?.at ?? lesson.updatedAt);
  if (HOURLY.has(code)) return now - last >= 60 * MINUTE ? { act: "restart", key, count: lesson.recovery?.key === key ? lesson.recovery.count : 0, reset: true } : { act: "wait" };
  const count = lesson.recovery?.key === key ? lesson.recovery.count : 0;
  if (count >= SUPERVISOR_MAX_RESTARTS) return { act: "skip" };
  return now - Date.parse(lesson.updatedAt) >= BACKOFF[count]! ? { act: "restart", key, count: count + 1, reset: code === "STUDIO-AI-ALL-PROVIDERS" } : { act: "wait" };
}
/** Presentations: «no money» hourly, anything else up to three times with growing pauses. */
export function deckDecision(deck: { error?: string | null; updatedAt: string; recovery?: { count: number; at: string }; parentStopped?: boolean }, now: number): SupervisorAction {
  // D-217: the parent stopped it on purpose (e.g. to add screenshots); only their «Продовжити» continues it.
  if (deck.parentStopped || /^Підготовку зупинено/u.test(deck.error ?? "")) return { act: "skip" };
  // D-265: the agents already used every attempt on the reviewer's remarks; more of the same only costs money.
  if (isHeldDeck(deck.error)) return { act: "skip" };
  // D-268: the service did not answer many times in a row, and each request may have been charged.
  if (deck.error === NO_ANSWER) return { act: "skip" };
  const money = /кошт|баланс|поповн|quota|ліміт/iu.test(deck.error ?? "");
  const count = deck.recovery?.count ?? 0;
  const last = Date.parse(deck.recovery?.at ?? deck.updatedAt);
  if (money) return now - last >= 60 * MINUTE ? { act: "restart", key: "deck", count, reset: false } : { act: "wait" };
  if (count >= 3) return { act: "skip" };
  return now - last >= [5, 30, 120][count]! * MINUTE ? { act: "restart", key: "deck", count: count + 1, reset: false } : { act: "wait" };
}

type Row = { id: string; family_id: string; updated_at: string; state: string; phase: string; cursor: string; token: string; code: string | null; recovery: StudioProject["autoRecovery"] | null };
export async function superviseStudio(now = Date.now()) {
  const db = createServiceClient();
  const since = new Date(now - 3 * 24 * 60 * MINUTE).toISOString();
  const { data, error } = await db.from("jobs").select("id,family_id,updated_at,state:payload->>state,phase:payload->>phase,cursor:payload->>cursor,token:payload->>token,code:payload->failureDiagnostic->>code,recovery:payload->autoRecovery")
    .eq("type", STUDIO_PROJECT).gte("updated_at", since).in("payload->>state", ["failed", "planning", "generating", "publishing"]).limit(100).returns<Row[]>();
  if (error) throw new Error("Supervisor lookup failed");
  const report = { restarted: 0, woken: 0, decks: 0 };
  for (const row of data ?? []) {
    try {
      if (row.state === "failed") report.restarted += await restartLesson(row, now) ? 1 : 0;
      else if (studioActive(row.state as StudioState)) report.woken += await wakeLesson(row, now) ? 1 : 0;
    } catch (err) { console.warn("studio supervisor deferred", row.id, err instanceof Error ? err.message : err); }
  }
  report.decks = await superviseDecks(now).catch(() => 0);
  await recoverDeckQueue().catch(() => console.warn("Presentation queue sweep deferred"));
  // D-214: the first Shorts from lessons already on the channel (once per family).
  const shorts = await backfillShorts().catch(e => { console.warn("shorts backfill deferred", e instanceof Error ? e.message : e); return 0; });
  // D-245: older lesson videos are rendered again without long quiet pauses (a couple at a time).
  const pauses = await recheckOldVideoPauses().catch(e => { console.warn("pause recheck deferred", e instanceof Error ? e.message : e); return 0; });
  return { ...report, ...(shorts ? { shorts } : {}), ...(pauses ? { pauses } : {}) };
}
async function restartLesson(row: Row, now: number) {
  const decision = lessonDecision({ state: row.state, phase: row.phase, cursor: Number(row.cursor) || 0, updatedAt: row.updated_at, code: row.code ?? undefined, recovery: row.recovery ?? undefined }, now);
  if (decision.act !== "restart") return false;
  const project = await readStudioProject(row.family_id, row.id);
  if (!project || project.state !== "failed") return false;
  // A fresh hour for the money: all three AIs are tried again from the main one.
  await saveStudioProject(row.family_id, row.id, project, { autoRecovery: { key: decision.key, count: decision.count, at: new Date(now).toISOString() }, ...(decision.reset ? { fundsOut: undefined, providerAvoid: undefined } : {}) });
  const result = await restartAttentionItem(row.family_id, "lesson", row.id);
  console.warn("studio supervisor restart", row.id, row.code, decision.count, result.status);
  return result.status === "ok";
}
/** A step can be left behind when its invocation ended early: hand it to a fresh worker. */
async function wakeLesson(row: Row, now: number) {
  const scope = forFamily(row.family_id);
  const { data: steps, error } = await scope.select("jobs", "id,status,run_after,locked_until").eq("type", STUDIO_STEP).eq("payload->>projectId", row.id).eq("payload->>token", row.token).in("status", ["queued", "running"]).limit(2)
    .returns<{ id: string; status: string; run_after: string; locked_until: string | null }[]>();
  if (error) return false;
  const step = steps?.[0];
  if (step?.status === "queued") {
    if (Date.parse(step.run_after) > now - MINUTE) return false;
    await requestStudioContinuation(row.family_id, row.id, row.token); return true;
  }
  if (step?.status === "running") {
    if (!step.locked_until || Date.parse(step.locked_until) > now - MINUTE) return false;
    const freed = await scope.update("jobs", { status: "queued", locked_until: null, run_after: new Date(now).toISOString() }).eq("id", step.id).eq("status", "running").eq("locked_until", step.locked_until).select("id").maybeSingle();
    if (freed.error || !freed.data) return false;
    await requestStudioContinuation(row.family_id, row.id, row.token); return true;
  }
  if (now - Date.parse(row.updated_at) < LOST_STEP) return false;
  // Active, yet no step at all for ten minutes: stop it with a reason, the next pass restarts it.
  const project = await readStudioProject(row.family_id, row.id);
  if (!project || project.token !== row.token || !studioActive(project.state)) return false;
  await saveStudioProject(row.family_id, row.id, project, { state: "failed", activeCall: false, error: "STUDIO-PROCESSING: крок підготовки загубився. Наглядач перезапустить урок автоматично; готові частини збережено.", failureDiagnostic: { phase: project.phase, code: "STUDIO-PROCESSING", paths: [], category: "processing", at: new Date(now).toISOString() } });
  return true;
}
async function superviseDecks(now: number) {
  const db = createServiceClient();
  const since = new Date(now - 3 * 24 * 60 * MINUTE).toISOString();
  const { data, error } = await db.from("jobs").select("id,family_id,updated_at,error:deck_card->>error").eq("type", DECK_TYPE).eq("deck_card->>state", "error").gte("updated_at", since).limit(50)
    .returns<{ id: string; family_id: string; updated_at: string; error: string | null }[]>();
  if (error) return 0;
  let restarted = 0;
  for (const row of data ?? []) {
    try {
      const deck = await getDeck(row.family_id, row.id);
      if (!deck || deck.state !== "error") continue;
      const decision = deckDecision({ error: deck.error, updatedAt: row.updated_at, recovery: deck.autoRecovery, parentStopped: deck.parentStopped }, now);
      if (decision.act !== "restart") continue;
      const marked = await updateDeck(row.family_id, row.id, deck, { autoRecovery: { count: decision.count, at: new Date(now).toISOString() } });
      void marked;
      const result = await restartAttentionItem(row.family_id, "presentation", row.id);
      if (result.status === "ok") restarted++;
    } catch (err) { console.warn("deck supervisor deferred", row.id, err instanceof Error ? err.message : err); }
  }
  return restarted;
}
