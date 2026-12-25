import "server-only";
import { BRAINSTORM_TYPE, type BrainstormSession } from "@/lib/brainstorm";
import { redactPublic } from "@/lib/brainstorm-materials";
import { canRemind, canSend, devTag, isOpen, orderText, orderTitle, stateNow, type DevAgent, type DevOrder } from "@/lib/jarvis-dev";
import { privateWords } from "@/server/brainstorm/backlog";
import { mergePr, planEvidence, prByMark, repoPr } from "@/server/brainstorm/pr-review";
import { loadSession } from "@/server/brainstorm/service";
import { forFamily } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { connected, julesResult, send } from "./dev-agents";
import { handoffId, handoffs, stableId } from "./handoff";

export const DEV_TYPE = "jarvis.dev";
const SETTINGS_TYPE = "jarvis.dev_settings";
/** JARVIS alone starts no more than this in a day, so a mistake cannot eat the weekly limit of the subscription. */
export const AUTO_PER_DAY = 3;
const DAY = 86_400_000;
const LISTED = 30;

async function read(familyId: string, id: string): Promise<DevOrder | null> {
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("type", DEV_TYPE).eq("id", id).maybeSingle<{ payload: DevOrder }>();
  if (error) throw new Error("Не вдалося прочитати завдання.");
  return data?.payload?.version === 1 ? data.payload : null;
}
/** Saves over exactly the version that was read: two devices can never both start the same order. */
async function save(familyId: string, old: DevOrder, patch: Partial<DevOrder>): Promise<DevOrder> {
  const next: DevOrder = { ...old, ...patch, revision: old.revision + 1, updatedAt: new Date().toISOString() };
  const { data, error } = await forFamily(familyId).update("jobs", { payload: next }).eq("id", old.id).eq("type", DEV_TYPE)
    .eq("payload->>revision", String(old.revision)).select("id").maybeSingle<{ id: string }>();
  if (error || !data) throw new Error("Стан завдання вже змінився. Онови сторінку.");
  return next;
}
async function insert(familyId: string, o: Pick<DevOrder, "id" | "agent" | "title" | "text" | "plan">): Promise<DevOrder> {
  const at = new Date().toISOString();
  const order: DevOrder = { version: 1, revision: 0, ...o, state: "new", createdAt: at, updatedAt: at, runs: [] };
  const { error } = await forFamily(familyId).insert("jobs", { id: o.id, type: DEV_TYPE, status: "done", payload: order });
  if (!error) return order;
  const known = error.code === "23505" ? await read(familyId, o.id) : null;
  if (known) return known;
  throw new Error("Не вдалося зберегти завдання.");
}

export async function listOrders(familyId: string): Promise<DevOrder[]> {
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("type", DEV_TYPE).order("created_at", { ascending: false }).limit(LISTED).returns<{ payload: DevOrder }[]>();
  if (error) throw new Error("Не вдалося прочитати завдання на розробку.");
  return (data ?? []).map(r => r.payload).filter(o => o?.version === 1);
}

/** The child's name and contacts never reach an AI or the public repository. Repeating the id finds the same order. */
export async function createOrder(familyId: string, input: { id: string; agent: DevAgent; text: string }) {
  const text = redactPublic(input.text, await privateWords(familyId)).text;
  return insert(familyId, { id: input.id, agent: input.agent, text, title: orderTitle(text) });
}

async function launch(familyId: string, o: DevOrder, by: "parent" | "jarvis", opts: { sure?: boolean; remark?: string } = {}): Promise<DevOrder> {
  const state = stateNow(o, Date.now());
  const again = opts.remark !== undefined && (state === "pr" || state === "closed");
  const remind = canRemind(o, Date.now());
  if (!again && !remind && !canSend(state, opts.sure === true)) return o;
  if (!connected()[o.agent]) throw new Error("Цього виконавця ще не підключено. Скопіюй йому текст завдання.");
  // A reminder or a retry after a failed sending keeps the remark it was for.
  const remark = opts.remark ?? (remind || !o.runs.at(-1)?.url ? o.runs.at(-1)?.remark : undefined);
  // Claimed before sending: the service itself does not notice a repeat.
  const claimed = await save(familyId, o, { state: "sending", error: undefined, runs: [...o.runs, { at: new Date().toISOString(), by, ...(remark ? { remark } : {}) }] });
  const sent = await send(o.agent, devTag(o.id), o.title, o.plan ? o.text : orderText(o, remark, o.pr?.number));
  if (sent.result === "sent") {
    const runs = claimed.runs.with(-1, { ...claimed.runs.at(-1)!, ...(sent.url ? { url: sent.url } : {}), ...(sent.session ? { session: sent.session } : {}) });
    return save(familyId, claimed, { state: "sent", runs });
  }
  return save(familyId, claimed, sent.result === "unsure" ? { state: "unsure" } : { state: "failed", error: sent.error });
}

async function known(familyId: string, id: string) {
  const o = await read(familyId, id);
  if (!o) throw new Error("Цього завдання вже немає.");
  return o;
}
export const startOrder = async (familyId: string, id: string, sure = false) => launch(familyId, await known(familyId, id), "parent", { sure });

/** Sends the result back; the same pull request goes on. */
export async function remarkOrder(familyId: string, id: string, remark: string) {
  const o = await known(familyId, id);
  if (o.plan) throw new Error("Це завдання з плану: поверни його із зауваженням у самому плані.");
  if (!o.pr) throw new Error("Результату ще немає.");
  return launch(familyId, o, "parent", { remark: redactPublic(remark, await privateWords(familyId)).text });
}

/** Only this record: a running AI is stopped in its own window. */
export async function closeOrder(familyId: string, id: string) {
  const o = await known(familyId, id);
  return isOpen(o.state) ? save(familyId, o, { state: "closed" }) : o;
}

/** The planned task goes out once for every handover of it, so a double tap cannot start two. */
export async function startPlanTask(familyId: string, roomId: string, seen: { plan: string; task: string; version: number }, by: "parent" | "jarvis" = "parent", sure = false) {
  const s = await loadSession(familyId, roomId);
  const h = s && (await handoffs(familyId, s, "claude")).current.find(x => x.plan === seen.plan && x.task === seen.task);
  if (!s || !h?.pack || h.version !== seen.version) throw new Error("Стан завдання вже змінився. Онови сторінку.");
  const o = await insert(familyId, { id: planOrderId(roomId, h), agent: "claude", title: `${h.task}. ${h.title}`, text: h.pack, plan: { room: roomId, task: h.task } });
  return launch(familyId, o, by, { sure });
}
export const planOrderId = (roomId: string, h: { plan: string; task: string; version: number }) => stableId("dev", handoffId(roomId, h.plan, h.task), h.version);

async function resultOf(familyId: string, o: DevOrder) {
  if (o.plan) {
    const s = await loadSession(familyId, o.plan.room);
    const since = Date.parse(o.runs.at(-1)?.at ?? o.createdAt);
    const found = s && (await planEvidence(s)).filter(p => p.taskId === o.plan!.task && Date.parse(p.committedAt) > since).sort((a, b) => b.number - a.number)[0];
    return found ? repoPr(found.number) : null;
  }
  const session = o.agent === "gemini" ? o.runs.at(-1)?.session : undefined;
  if (session) {
    const r = await julesResult(session);
    if (r.failed) return "failed" as const;
    if (r.pr) return repoPr(r.pr);
  }
  return prByMark(devTag(o.id));
}

/** Reads GitHub and records what appeared there. Starts and merges nothing. */
export async function refreshOrder(familyId: string, o: DevOrder): Promise<DevOrder> {
  const state = stateNow(o, Date.now());
  if (!isOpen(state) || (state === "new" && o.agent !== "codex") || state === "sending") return o;
  const found = await resultOf(familyId, o);
  if (found === "failed") return state === "failed" ? o : save(familyId, o, { state: "failed", error: "виконавець не впорався" });
  // After a remark the old commit is still there: it is not the new result.
  if (!found || (state !== "pr" && o.pr?.sha === found.sha && found.state !== "merged")) return o;
  const next = found.state === "open" ? "pr" as const : found.state;
  const checks = found.draft && found.checks === "pass" ? "wait" as const : found.checks;
  if (o.state === next && o.pr?.sha === found.sha && o.pr.checks === checks) return o;
  return save(familyId, o, { state: next, error: undefined, pr: { number: found.number, url: found.url, sha: found.sha, checks, at: new Date().toISOString() } });
}

/** Into the main version, and only the commit whose checks have passed: read again right before merging. */
export async function releaseOrder(familyId: string, id: string) {
  const o = await refreshOrder(familyId, await known(familyId, id));
  if (o.state === "merged") return o;
  if (o.state !== "pr" || o.pr?.checks !== "pass") throw new Error("Випускати ще не можна: перевірки не пройдено.");
  await mergePr(o.pr.number, o.pr.sha);
  return save(familyId, o, { state: "merged" });
}

const settingsId = (familyId: string) => stableId("dev-settings", familyId);
export async function readAuto(familyId: string): Promise<boolean> {
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("type", SETTINGS_TYPE).eq("id", settingsId(familyId)).maybeSingle<{ payload: { auto?: boolean } }>();
  if (error) throw new Error("Не вдалося прочитати налаштування.");
  return data?.payload?.auto === true;
}
export async function saveAuto(familyId: string, auto: boolean) {
  const scope = forFamily(familyId), id = settingsId(familyId), payload = { auto };
  const added = await scope.insert("jobs", { id, type: SETTINGS_TYPE, status: "done", payload });
  if (!added.error) return;
  const { error } = await scope.update("jobs", { payload }).eq("id", id).eq("type", SETTINGS_TYPE);
  if (error) throw new Error("Не вдалося зберегти.");
}

/** Approved by all three AIs at exactly this commit. */
async function approved(familyId: string, o: DevOrder) {
  if (!o.plan) return true;
  const s: BrainstormSession | null = await loadSession(familyId, o.plan.room);
  const r = s && !s.askAll ? s.prReviews?.find(x => x.pr === o.pr?.number && x.sha === o.pr.sha) : undefined;
  return r?.state === "done" && r.verdict === "approve" && !r.missed?.length;
}

/** Tasks of approved plans that nobody has taken yet. */
async function startWaiting(familyId: string, now: number) {
  const orders = await listOrders(familyId);
  let left = AUTO_PER_DAY - orders.flatMap(o => o.runs).filter(r => r.by === "jarvis" && now - Date.parse(r.at) < DAY).length;
  if (left <= 0 || !connected().claude) return 0;
  const { data, error } = await forFamily(familyId).select("jobs", "id").eq("type", BRAINSTORM_TYPE).not("payload->handoffs", "is", null)
    .order("created_at", { ascending: false }).limit(20).returns<{ id: string }[]>();
  if (error) throw new Error("Plans lookup failed");
  let started = 0;
  for (const { id } of data ?? []) {
    const s = await loadSession(familyId, id);
    if (!s || s.private || s.askAll) continue;
    for (const h of (await handoffs(familyId, s)).current) {
      if (left <= 0) return started;
      if (h.phase !== "delivered" || !h.pack || orders.some(o => o.id === planOrderId(id, h))) continue;
      // Switched off meanwhile: stop at once.
      if (!await readAuto(familyId)) return started;
      await startPlanTask(familyId, id, h, "jarvis");
      left--; started++;
    }
  }
  return started;
}

/** The five-minute pass: reads the results; starts and releases by itself only where the parent switched it on. */
export async function superviseDev(now = Date.now(), deadline = now + 120_000): Promise<number> {
  const db = createServiceClient();
  const [open, auto] = await Promise.all([
    db.from("jobs").select("family_id,payload").eq("type", DEV_TYPE).in("payload->>state", ["new", "sending", "unsure", "sent", "pr"]).gte("created_at", new Date(now - 14 * DAY).toISOString()).order("updated_at", { ascending: true }).limit(20).returns<{ family_id: string; payload: DevOrder }[]>(),
    db.from("jobs").select("family_id").eq("type", SETTINGS_TYPE).eq("payload->>auto", "true").returns<{ family_id: string }[]>(),
  ]);
  if (open.error || auto.error) throw new Error("Development lookup failed");
  const byItself = new Set((auto.data ?? []).map(r => r.family_id));
  let steps = 0;
  const tryIt = async (what: () => Promise<unknown>) => { if (Date.now() > deadline) return; try { if (await what()) steps++; } catch (e) { console.warn("jarvis dev deferred", e instanceof Error ? e.message : e); } };
  for (const row of open.data ?? []) await tryIt(async () => {
    const o = await refreshOrder(row.family_id, row.payload);
    if (o.state === "pr" && o.pr?.checks === "pass" && byItself.has(row.family_id) && await approved(row.family_id, o) && await readAuto(row.family_id)) await releaseOrder(row.family_id, o.id);
    return o !== row.payload;
  });
  for (const familyId of byItself) await tryIt(() => startWaiting(familyId, now));
  return steps;
}
