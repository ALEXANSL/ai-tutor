import "server-only";
import { send } from "@vercel/queue";
import { forFamily } from "@/server/db/family-scope";
import { runJobs } from "@/server/jobs/runner";
import { WORK_TYPE } from "./store";
import { registerDeckJobs } from "./workflow";

const topic = "presentation-narration";
interface Delivery { familyId: string; id: string; jobId: string }
interface Work { id: string; status: string; run_after: string; locked_until: string | null; updated_at: string; created_at?: string }

async function pendingWork(familyId: string, id: string) {
  const result = await forFamily(familyId).select("jobs", "id,status,run_after,locked_until,updated_at,created_at")
    .eq("type", WORK_TYPE).eq("dedupe_key", `${WORK_TYPE}:${id}`).in("status", ["queued", "running"]).maybeSingle<Work>();
  if (result.error) throw new Error("Не вдалося перевірити фонове завдання.");
  return result.data;
}
function delayFor(work: Work) {
  const date = work.status === "running" ? work.locked_until : work.run_after;
  return date ? Math.max(0, Math.ceil((Date.parse(date) - Date.now()) / 1000)) : 0;
}
/** The broker refuses a new message delayed for longer than it is kept (7 days), and a redelivery later
 * than an hour. 2026-12-31: lessons parked until March were refused both ways, so their deliveries came
 * back at once and asked the database again and again all night. */
const MAX_DELAY_SECONDS = 6 * 86400;
export const MAX_REDELIVERY_SECONDS = 3600;
async function publish(message: Delivery, key: string, delaySeconds: number) {
  await send(topic, message, { idempotencyKey: key, delaySeconds: Math.min(delaySeconds, MAX_DELAY_SECONDS), retentionSeconds: 604800 });
}

/** Await the broker's acceptance before acknowledging the parent request. */
export async function kickDeck(familyId: string, id: string, handoff = false) {
  const work = await pendingWork(familyId, id);
  if (!work) return;
  // D-197: a deck handed over by an older deployment gets a key of its own (the old wake key may be spent).
  if (handoff) { await publish({ familyId, id, jobId: work.id }, `handoff-${work.id}-${work.updated_at}-${process.env.VERCEL_DEPLOYMENT_ID ?? "local"}`, delayFor(work)); return; }
  // Recover a lost delivery even when the broker still remembers the original start key.
  // Polls in the same recovery window share a key; the DB lease guards actual execution.
  const due = Date.parse((work.status === "running" ? work.locked_until : work.run_after) ?? work.updated_at);
  const window = Math.max(0, Math.floor((Date.now() - due) / 300000));
  await publish({ familyId, id, jobId: work.id }, `wake-${work.id}-${work.updated_at}-${window}`, delayFor(work));
}

/** Alex 2026-12-08: seven re-layouts at once (each rereads and rewrites a large deck row and
 * renders an MP4) choked the database for the whole app. At most this many decks work at once;
 * the rest wait their turn in the queue. */
export const MAX_PARALLEL_DECKS = 1;
const TURN_WAIT_SECONDS = 90;
async function busyWorkers(familyId: string) {
  const result = await forFamily(familyId).count("jobs").eq("type", WORK_TYPE).eq("status", "running")
    .gt("locked_until", new Date().toISOString());
  return result.error ? 0 : result.count ?? 0;
}

/** D-190 (Alex 2026-12-13 «чому зупиняється підготовка»): with one slot and twelve decks queued,
 * whichever redelivered message hit the free slot ran one step, so every deck started and none
 * finished. Oldest live deck goes first; a deck whose job has not moved for ALIVE_MS is skipped so a
 * lost delivery cannot block the line. */
const ALIVE_MS = 10 * 60 * 1000;
async function olderDeckWaiting(familyId: string, work: Work) {
  if (!work.created_at) return false;
  const now = Date.now();
  const result = await forFamily(familyId).count("jobs").eq("type", WORK_TYPE).eq("status", "queued")
    .lte("run_after", new Date(now).toISOString()).gte("updated_at", new Date(now - ALIVE_MS).toISOString())
    .lt("created_at", work.created_at);
  return !result.error && (result.count ?? 0) > 0;
}

function productionBase(): string | null {
  const configured = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "";
  try { const url = new URL(configured); return url.protocol === "https:" && !url.username && !url.password ? url.origin : null; } catch { return null; }
}
let newest: { id: string | null; at: number } | undefined;
/** The deployment serving the production domain now (cached a minute per instance); null when unknown. */
async function newestDeployment(base: string, fetchImpl: typeof fetch): Promise<string | null> {
  if (newest && Date.now() - newest.at < 60_000) return newest.id;
  const id = await fetchImpl(`${base}/api/presentations/continue`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) })
    .then(r => r.ok ? r.json() as Promise<{ deployment?: unknown }> : null)
    .then(body => typeof body?.deployment === "string" && body.deployment.startsWith("dpl_") ? body.deployment : null)
    .catch(() => null);
  newest = { id, at: Date.now() };
  return id;
}
/** True when the newest production deployment accepted the deck; any doubt keeps it here (never a stop). */
export async function handOffToNewest(familyId: string, id: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const own = process.env.VERCEL_DEPLOYMENT_ID;
  const base = productionBase();
  if (process.env.VERCEL_ENV !== "production" || !own || !base) return false;
  const latest = await newestDeployment(base, fetchImpl);
  if (!latest || latest === own) return false;
  const { deckWakeToken } = await import("./wake-auth");
  const response = await fetchImpl(`${base}/api/presentations/continue`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "content-type": "application/json", authorization: `Bearer ${deckWakeToken(familyId, id)}` },
    body: JSON.stringify({ familyId, id, handoff: true }),
  }).catch(() => null);
  return response?.status === 202;
}
/** Test hook: forget the cached newest deployment. */
export function resetNewestDeployment() { newest = undefined; }

export class WaitForDeck extends Error {
  constructor(readonly seconds: number) { super("Waiting for the saved retry time or worker lease"); }
}

/** The broker redelivers an unacknowledged message if this invocation dies.
 * Commit the next durable delivery before acknowledging this one. */
export async function consumeDeck(message: Delivery) {
  const { familyId, id, jobId } = message;
  const work = await pendingWork(familyId, id);
  if (!work || work.id !== jobId) return;
  // D-197: queue messages stay on the deployment that sent them, so a lesson started from a tab
  // opened before a release ran wholly on the old code. Hand it to the newest deployment instead.
  if (await handOffToNewest(familyId, id)) return;
  const delay = delayFor(work);
  // A long wait is a new message, one for all deliveries of this deck that came within the hour.
  if (delay > MAX_REDELIVERY_SECONDS) { await publish(message, `rest-${jobId}-${work.updated_at}-${Math.floor(Date.now() / 3600000)}`, delay); return; }
  if (delay > 0) throw new WaitForDeck(delay);
  if (work.status === "queued" && await busyWorkers(familyId) >= MAX_PARALLEL_DECKS) throw new WaitForDeck(TURN_WAIT_SECONDS);
  if (work.status === "queued" && await olderDeckWaiting(familyId, work)) throw new WaitForDeck(TURN_WAIT_SECONDS);
  registerDeckJobs();
  await runJobs({ budgetMs: 240000, maxJobs: 1, target: { familyId, type: WORK_TYPE, dedupeKey: `${WORK_TYPE}:${id}`, jobId } });
  const next = await pendingWork(familyId, id);
  if (!next || next.id !== jobId) return;
  if (next.status === "running" || work.updated_at === next.updated_at) throw new WaitForDeck(Math.max(2, delayFor(next)));
  await publish(message, `step-${jobId}-${next.updated_at}`, delayFor(next));
}
