import "server-only";
import { teamQuestion, teamFor, prepareTeam } from "@/lib/brainstorm-team";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callStructured, defaultRouterDeps, type ProviderAdapters } from "@/server/ai/router";
import { AiNotConfiguredError, ProviderError, type ModelRoute } from "@/server/ai/types";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { geminiStudio } from "@/server/studio/gemini";
import { buildAttachments, libraryIndex, type MaterialRequest } from "@/server/brainstorm/materials";
import { publishBacklogFiles } from "@/server/brainstorm/backlog";
import { MAX_ATTACHMENTS } from "@/lib/brainstorm-materials";
import { planCritiquePrompt, reviewSchema, type ReviewBy } from "@/lib/brainstorm-review";
import {
  AGENTS, BRAINSTORM_TYPE, MAX_ROUND_TRIES, TOPICS, coerceTurn, afterRound, cleanTags, conclusionOf, rememberedSummary, displayTitle, withCatalog, type CatalogItem, type Topic, continueWith, newSession, roundPrompt, round6, summaryPrompt, summarySchema, turnSchema,
  devPlanPrompt, devPlanSchema, missingReplies, approveBySelf, planProblems, type Agent, type DevPlan, type BrainstormMessage, type BrainstormSession,
} from "@/lib/brainstorm";
import { withCase } from "@/server/jarvis/case";

/**
 * D-152: «Мозковий штурм ШІ». Sessions are `jobs` rows (type `brainstorm.session`, status "done",
 * so the job runner never claims them), like the catalog archive: no SQL migration.
 * One server call runs one round: the three AIs answer in parallel (each sees all earlier rounds),
 * so a round stays well inside the 300 s worker limit. An open page calls the next round itself; with the
 * page closed `./away` does, up to the number of rounds the parent allowed.
 */

type Model = { provider: "anthropic" | "openai" | "gemini"; model: string };
type Who = Agent | "summary" | "plan_draft" | "plan_review";
/** Strongest model of each provider, with a reserve if the primary is down or unknown.
 * Seeded once into `model_routes` (role `brainstorm.<agent>`); an edited row there wins. */
export const BRAINSTORM_ROUTES: Record<Who, { primary: Model; fallback: Model; maxTokens: number }> = {
  claude: { primary: { provider: "anthropic", model: "claude-opus-5-5" }, fallback: { provider: "anthropic", model: "claude-sonnet-5" }, maxTokens: 4000 },
  gpt: { primary: { provider: "openai", model: "gpt-5.4" }, fallback: { provider: "anthropic", model: "claude-sonnet-5" }, maxTokens: 6000 },
  // Gemini Pro thinks before answering; the thinking counts against the output allowance.
  gemini: { primary: { provider: "gemini", model: "gemini-3.1-pro-preview" }, fallback: { provider: "gemini", model: "gemini-3.1-flash-lite" }, maxTokens: 24000 },
  summary: { primary: { provider: "anthropic", model: "claude-opus-5-5" }, fallback: { provider: "openai", model: "gpt-5.4" }, maxTokens: 4000 },
  // D-167: Claude (the model behind Claude Code) drafts the work split, GPT (behind Codex) checks and agrees it.
  plan_draft: { primary: { provider: "anthropic", model: "claude-opus-5-5" }, fallback: { provider: "anthropic", model: "claude-sonnet-5" }, maxTokens: 8000 },
  plan_review: { primary: { provider: "openai", model: "gpt-5.4" }, fallback: { provider: "anthropic", model: "claude-sonnet-5" }, maxTokens: 8000 },
};
const PRICES = [
  { provider: "openai", model: "gpt-5.4", input_usd_per_mtok: 2.5, output_usd_per_mtok: 15, cache_read_usd_per_mtok: 0.25, notes: "GPT-5.4 <=272K tokens; docs/03." },
  { provider: "anthropic", model: "claude-opus-5-5", input_usd_per_mtok: 4, output_usd_per_mtok: 20, cache_read_usd_per_mtok: 0.2, notes: "docs/03 2.1" },
  { provider: "anthropic", model: "claude-sonnet-5", input_usd_per_mtok: 2, output_usd_per_mtok: 10, notes: "docs/03" },
  { provider: "gemini", model: "gemini-3.1-pro-preview", input_usd_per_mtok: 2, output_usd_per_mtok: 12, cache_read_usd_per_mtok: 0.2, notes: "Gemini 3.1 Pro preview, <=200K prompt; ai.google.dev/pricing, D-152." },
  { provider: "gemini", model: "gemini-3.1-flash-lite", input_usd_per_mtok: 0.25, output_usd_per_mtok: 1.5, notes: "Workshop source and design, docs/03." },
];
const TIMEOUT_MS = 150_000;

let prompts: Record<string, string> | undefined;
type Section = "participant" | "summary" | "plan_draft" | "plan_review" | "plan_critique" | "code_review";
function promptSection(name: Section) {
  if (!prompts) {
    const text = readFileSync(join(process.cwd(), "prompts/brainstorm.md"), "utf8");
    prompts = Object.fromEntries(text.split(/^## /m).slice(1).map(part => {
      const nl = part.indexOf("\n");
      return [part.slice(0, nl).trim(), part.slice(nl + 1).trim()];
    }));
  }
  const own = prompts[name];
  if (!own) throw new Error(`prompts/brainstorm.md has no "${name}" section.`);
  return own;
}

async function route(familyId: string, who: Who): Promise<ModelRoute> {
  const plan = BRAINSTORM_ROUTES[who], role = `brainstorm.${who}`;
  const db = createServiceClient();
  const prices = await db.from("model_prices").upsert(PRICES, { onConflict: "provider,model", ignoreDuplicates: true });
  if (prices.error) throw new AiNotConfiguredError("brainstorm_price");
  const seeded = await db.from("model_routes").upsert({
    family_id: familyId, role,
    primary_provider: plan.primary.provider, primary_model: plan.primary.model,
    fallback_provider: plan.fallback.provider, fallback_model: plan.fallback.model,
    params: { max_tokens: plan.maxTokens, effort: "medium", timeout_ms: TIMEOUT_MS, budget_policy: "primary" },
  }, { onConflict: "family_id,role", ignoreDuplicates: true });
  if (seeded.error) throw new AiNotConfiguredError("brainstorm_route");
  const { data, error } = await forFamily(familyId).select("model_routes", "*").eq("role", role).maybeSingle<ModelRoute>();
  if (error || !data) throw new AiNotConfiguredError("brainstorm_route_read");
  // Rows seeded earlier keep their models, but never a smaller answer allowance than the plan
  // (Gemini Pro's thinking counts against it; a cut answer is a lost, paid turn).
  const params = (data.params ?? {}) as Record<string, unknown>;
  return { ...data, params: { ...params, max_tokens: Math.max(Number(params.max_tokens) || 0, plan.maxTokens) } } as ModelRoute;
}

/** The workshop's Gemini adapter answers with an envelope; a failed answer is a provider error here. */
const gemini: ProviderAdapters["structured"][string] = async req => {
  const { data, usage } = await geminiStudio(req);
  if (data.failure && req.schema === turnSchema && data.failure.code !== "STUDIO-AI-INCOMPLETE") {
    // Close-but-not-exact turns are kept (see coerceTurn) instead of losing Gemini's paid answer.
    const fixed = turnSchema.safeParse(coerceTurn(data.result));
    if (fixed.success && fixed.data.message) return { data: fixed.data, usage };
  }
  if (data.failure) throw new ProviderError(`gemini ${data.failure.code}${data.failure.paths.length ? ` ${data.failure.paths.slice(0, 4).join(",")}` : ""}`, "gemini", 200, true);
  return { data: data.result, usage };
};
const deps = { ...defaultRouterDeps, providers: { ...defaultRouterDeps.providers, structured: { ...defaultRouterDeps.providers.structured, gemini } } };

export async function ask<S extends z.ZodType>(familyId: string, sessionId: string, who: Who, prompt: string, schema: S, sectionOverride?: Section) {
  const r = await route(familyId, who);
  const section = sectionOverride ?? (who === "summary" || who === "plan_draft" || who === "plan_review" ? who : "participant");
  const answer = await callStructured(r.role, { system: promptSection(section), prompt, schema, ...(section === "summary" ? { work: "short-summary" as const } : {}) },
    { familyId, ref: { table: "jobs", id: sessionId } }, { ...deps, loadRoute: async () => r });
  return { result: schema.parse(answer.result) as z.infer<S>, model: `${answer.model.provider}/${answer.model.model}`, costUsd: answer.costUsd };
}

// ---------- storage ----------

/** D-168: the catalogue rows (no transcripts); filtering and search are pure rules in lib. */
export async function listSessions(familyId: string): Promise<CatalogItem[]> {
  const { data, error } = await forFamily(familyId)
    .select("jobs", "id, created_at, question:payload->>question, title:payload->>title, state:payload->>state, archived:payload->archived, topic:payload->>topic, tags:payload->tags, verdict:payload->summary->>verdict, forgotten:payload->forgotten, private:payload->private, round:payload->round, cost:payload->costUsd, updated:payload->>updatedAt")
    .eq("type", BRAINSTORM_TYPE).order("created_at", { ascending: false }).limit(500)
    .returns<{ id: string; created_at: string; question: string | null; title: string | null; state: string | null; archived: boolean | null; topic: string | null; tags: unknown; verdict: string | null; forgotten: string[] | null; private: boolean | null; round: number | null; cost: number | null; updated: string | null }[]>();
  if (error) throw new Error("Не вдалося прочитати сесії.");
  return (data ?? []).map(r => ({
    id: r.id, question: r.question ?? "", title: r.title, state: r.state ?? "paused", archived: typeof r.archived === "boolean" ? r.archived : null, private: r.private === true,
    topic: r.topic, tags: cleanTags(r.tags), verdict: r.private === true ? null : r.verdict && rememberedSummary({ verdict: r.verdict }, r.forgotten).verdict, round: Number(r.round) || 0, costUsd: Number(r.cost) || 0,
    createdAt: r.created_at, updatedAt: r.updated ?? r.created_at,
  }));
}

export async function loadSession(familyId: string, id: string): Promise<BrainstormSession | null> {
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("type", BRAINSTORM_TYPE).eq("id", id).maybeSingle<{ payload: BrainstormSession }>();
  if (error) throw new Error("Не вдалося прочитати сесію.");
  return data ? { ...data.payload, id } : null;
}

/** Saves only if nobody else saved meanwhile (`updatedAt` is the version), so two tabs never double-pay. */
async function save(familyId: string, s: BrainstormSession, expectUpdated: string) {
  const { data, error } = await forFamily(familyId).update("jobs", { payload: s })
    .eq("type", BRAINSTORM_TYPE).eq("id", s.id).eq("payload->>updatedAt", expectUpdated).select("id");
  if (error) throw new Error("Не вдалося зберегти сесію.");
  return (data?.length ?? 0) > 0;
}

export async function createSession(familyId: string, question: string, rounds: number, basedOnId?: string, opts: { materials?: MaterialRequest[]; library?: boolean; private?: boolean; note?: string } = {}) {
  const id = randomUUID();
  let s = newSession(id, question, rounds, new Date().toISOString());
  // D-177: materials are read before round 1, so every AI starts from them.
  if (opts.materials?.length) {
    const read = await buildAttachments(familyId, opts.materials.slice(0, MAX_ATTACHMENTS), { question, afterRound: 0 });
    s = { ...s, attachments: read.attachments, costUsd: round6(s.costUsd + read.costUsd) };
    if (read.errors.length) s.note = `Не вдалося прочитати: ${read.errors.join("; ")}`;
  }
  if (opts.library) s.libraryIndex = await libraryIndex(familyId).catch(() => undefined);
  if (opts.private) s.private = true;
  if (opts.note) s.note = [s.note, opts.note].filter(Boolean).join(" ");
  if (basedOnId && !opts.private) {
    const base = await loadSession(familyId, basedOnId);
    if (base && !base.private) {
      s = { ...s, basedOn: { id: base.id, title: displayTitle(base), verdict: conclusionOf(base) } };
      if (base.topic) s.topic = base.topic;
    }
  }
  const { error } = await forFamily(familyId).insert("jobs", { id, type: BRAINSTORM_TYPE, status: "done", payload: s });
  if (error) throw new Error("Не вдалося створити сесію.");
  return s;
}

/** D-168: Alex renames, files under a topic, archives or restores. Retries if a round saved meanwhile. */
export async function updateCatalog(familyId: string, id: string, change: { title?: string; topic?: string; archived?: boolean }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const s = await loadSession(familyId, id);
    if (!s) throw new Error("Сесію не знайдено.");
    const next: BrainstormSession = { ...s, updatedAt: new Date().toISOString() };
    if (change.title !== undefined) { next.title = change.title.trim().slice(0, 120) || undefined; next.catalogByAlex = true; }
    if (change.topic !== undefined && TOPICS.includes(change.topic as Topic)) { next.topic = change.topic as Topic; next.catalogByAlex = true; }
    if (change.archived !== undefined) next.archived = change.archived;
    if (await save(familyId, next, s.updatedAt)) return next;
  }
  throw new Error("Сесія щойно змінилась. Спробуй ще раз.");
}

/** Saves a change on the latest version (retries if a round saved meanwhile). */
export async function change(familyId: string, id: string, apply: (s: BrainstormSession) => BrainstormSession | Promise<BrainstormSession>) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const s = await loadSession(familyId, id);
    if (!s) throw new Error("Сесію не знайдено.");
    const next = { ...(await apply(s)), updatedAt: new Date().toISOString() };
    if (await save(familyId, next, s.updatedAt)) return next;
  }
  throw new Error("Сесія щойно змінилась. Спробуй ще раз.");
}

/** D-177: Alex adds files or library items; the AIs read them from the next round. */
export async function addMaterials(familyId: string, id: string, materials: MaterialRequest[]) {
  const s = await loadSession(familyId, id);
  if (!s) throw new Error("Сесію не знайдено.");
  const room = MAX_ATTACHMENTS - (s.attachments?.length ?? 0);
  if (room <= 0) throw new Error(`Уже додано ${MAX_ATTACHMENTS} матеріалів. Приберіть зайві.`);
  const read = await buildAttachments(familyId, materials.slice(0, room), { question: s.question, afterRound: s.round });
  const session = await change(familyId, id, cur => ({ ...cur, attachments: [...(cur.attachments ?? []), ...read.attachments], costUsd: round6(cur.costUsd + read.costUsd) }));
  return { session, errors: read.errors };
}

export async function removeMaterial(familyId: string, id: string, attachmentId: string) {
  return change(familyId, id, s => ({ ...s, attachments: (s.attachments ?? []).filter(a => a.id !== attachmentId) }));
}

/** D-177: give the AIs the overview of the app's library (fresh), or take it away. */
export async function setLibraryAccess(familyId: string, id: string, on: boolean) {
  const index = on ? await libraryIndex(familyId) : undefined;
  return change(familyId, id, s => ({ ...s, libraryIndex: index }));
}

/** D-177: tasks (never the discussion) to docs/backlog/ in the public repository. */
export async function publishBacklog(familyId: string, id: string) {
  const s = await loadSession(familyId, id);
  if (!s) throw new Error("Сесію не знайдено.");
  const backlog = await publishBacklogFiles(familyId, s);
  return change(familyId, id, cur => ({ ...cur, backlog }));
}

export async function deleteSession(familyId: string, id: string) {
  const { error } = await forFamily(familyId).delete("jobs").eq("type", BRAINSTORM_TYPE).eq("id", id);
  if (error) throw new Error("Не вдалося видалити сесію.");
}

// ---------- the discussion ----------

/** A round in flight holds the session this long (the worker limit is 300 s). */
const ROUND_LEASE_MS = 290_000;

/** Runs the next round if the session is running; returns the saved session. */
/** `away`: the server goes on by itself, so what it stops at waits for the parent. */
async function briefing(familyId: string, s: BrainstormSession) {
  const timeZone = await getFamilyTimezone(forFamily(familyId));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  // Library consent and private mode also govern the published news archive.
  const news = s.libraryIndex && !s.private && teamFor(teamQuestion(s)).market
    ? await import("@/server/news/store").then(async ({listNewsIssues}) =>
        (await listNewsIssues(familyId,8)).filter(i=>i.state==="published").flatMap(i=>i.verified ?? [])
      ).catch(()=>[])
    : [];
  return prepareTeam(s,news,today);
}

export async function runRound(familyId: string, id: string, away = false): Promise<BrainstormSession> {
  const s = await loadSession(familyId, id);
  if (!s) throw new Error("Сесію не знайдено.");
  if (s.state !== "running") return s;
  if (s.busyUntil && Date.parse(s.busyUntil) > Date.now()) return s;
  const known = await withCase(s, id => loadSession(familyId, id));
  const brief = await briefing(familyId,known);
  if (brief.hold) {
    const paused: BrainstormSession = {...s, state:"paused", busyUntil:undefined,
      ...(away ? {awaits:true as const}:{}),
      note: "Підготовка до раунду · " + brief.gaps.join(", ") + ". Моделі не викликали. " +
        (brief.rejected ? `Відхилено рядків попиту: ${brief.rejected}. ${brief.issues.join(" ")} ` : "") +
        "Додай дані або обери обговорення з тим, що є.",
      updatedAt:new Date().toISOString()};
    return (await save(familyId,paused,s.updatedAt)) ? paused : (await loadSession(familyId,id)) ?? s;
  }
  // Claim the round first so a second tab does not start the same paid round.
  const claimedAt = new Date().toISOString();
  const n = s.tries?.round === s.round + 1 ? s.tries.n + 1 : 1;
  if (n > MAX_ROUND_TRIES) {
    const stopped: BrainstormSession = { ...s, state: "paused", busyUntil: undefined, tries: undefined, ...(away ? { awaits: true as const } : {}), note: "Раунд двічі перервався, тож я зупинився, щоб не платити за повтори. Спробуй продовжити пізніше.", updatedAt: claimedAt };
    return (await save(familyId, stopped, s.updatedAt)) ? stopped : (await loadSession(familyId, id)) ?? s;
  }
  const claimed: BrainstormSession = { ...s, tries: { round: s.round + 1, n }, busyUntil: new Date(Date.now() + ROUND_LEASE_MS).toISOString(), updatedAt: claimedAt };
  if (!(await save(familyId, claimed, s.updatedAt))) return (await loadSession(familyId, id)) ?? s;
  const round = s.round + 1;
  const turns = await Promise.all(AGENTS.map(async (agent): Promise<BrainstormMessage> => {
    const at = () => new Date().toISOString();
    try {
      const prompt = roundPrompt(known, agent, round, brief);
      let { result, model, costUsd } = await ask(familyId, id, agent, prompt, turnSchema);
      // A turn that ignored the others gets one more try with the exact gap named (Gemini tended to
      // restate its own idea to Alex instead of answering Claude and ChatGPT).
      const missing = missingReplies(s, agent, round, result.replies);
      if (missing.length) {
        try {
          const retry = await ask(familyId, id, agent, `${prompt}\n\nТвоя попередня відповідь не відповіла учасникам: ${missing.join(", ")}. Напиши репліку заново: спершу дай кожному з них відповідь у replies і в тексті message, називаючи їх на ім'я.`, turnSchema);
          costUsd += retry.costUsd;
          if (missingReplies(s, agent, round, retry.result.replies).length < missing.length) ({ result, model } = retry);
        } catch (e) { console.error(`brainstorm ${agent} retry failed`, e); }
      }
      return { round, speaker: agent, text: result.message.trim(), position: result.position.trim(), agree: result.agree, consensus: result.agree ? result.consensus.trim() : "", replies: round > 1 ? result.replies.filter(r => r.point.trim()) : [], model, costUsd, at: at() };
    } catch (e) {
      console.error(`brainstorm ${agent} failed`, e);
      return { round, speaker: agent, text: "", error: e instanceof Error ? `${e.message.slice(0, 200)}${e instanceof ProviderError && e.status === 402 ? " (402)" : ""}` : "помилка", at: at() };
    }
  }));
  const cost = turns.reduce((sum, t) => sum + (t.costUsd ?? 0), 0);
  // Alex may have paused meanwhile: the paid round is still kept, on top of the latest version.
  let base = claimed;
  for (let attempt = 0; attempt < 3; attempt++) {
    let next = afterRound({ ...base, busyUntil: undefined }, round, turns, cost);
    if (base.state !== "running" && next.state === "running") next = { ...next, state: base.state };
    if (next.state === "consensus" || (next.state === "finished" && !next.summary)) next = await withSummary(familyId, next);
    next = { ...next, ...(away && base.state === "running" && next.state !== "running" ? { awaits: true as const } : {}), updatedAt: new Date().toISOString() };
    if (await save(familyId, next, base.updatedAt)) return published(next);
    const latest = await loadSession(familyId, id);
    if (!latest || latest.round !== s.round) return latest ?? next;
    base = latest;
  }
  throw new Error("Не вдалося зберегти раунд. Онови сторінку.");
}

/**
 * D-169: sessions live only in the private database (family-scoped `jobs`), never in the public
 * repository. Alex hands a record or plan to Claude/Codex himself (download or copy on the page).
 */
async function published(s: BrainstormSession) {
  return s;
}

async function withSummary(familyId: string, s: BrainstormSession): Promise<BrainstormSession> {
  try {
    const { result, model, costUsd } = await ask(familyId, s.id, "summary", summaryPrompt(await withCase(s, id => loadSession(familyId, id)), await briefing(familyId,s)), summarySchema);
    const { title, topic, tags, ...summary } = result;
    return withCatalog({ ...s, summary: { ...summary, model, costUsd }, costUsd: round6(s.costUsd + costUsd) }, { title, topic, tags });
  } catch (e) {
    console.error("brainstorm summary failed", e);
    return { ...s, note: "Підсумок не вдався. Натисни «Підсумуй» ще раз." };
  }
}

export async function continueSession(familyId: string, id: string, comment: string, rounds: number, hypotheses = false) {
  const s = await loadSession(familyId, id);
  if (!s) throw new Error("Сесію не знайдено.");
  if (s.state === "running") return s;
  const next = continueWith(s, comment, rounds, new Date().toISOString(), hypotheses === true);
  if (!(await save(familyId, next, s.updatedAt))) throw new Error("Сесія щойно змінилась. Онови сторінку.");
  return next;
}

/** Stops the discussion and writes the final summary. */
export async function finishSession(familyId: string, id: string) {
  const s = await loadSession(familyId, id);
  if (!s) throw new Error("Сесію не знайдено.");
  if (s.state === "running") throw new Error("Дочекайся кінця раунду або натисни «Пауза».");
  if (!s.messages.some(m => m.speaker !== "alex" && !m.error)) return s;
  const done = await withSummary(familyId, s);
  const next: BrainstormSession = { ...done, state: done.summary ? "finished" : s.state, updatedAt: new Date().toISOString() };
  if (!(await save(familyId, next, s.updatedAt))) throw new Error("Сесія щойно змінилась. Онови сторінку.");
  return published(next);
}

/** The parent opened it: nothing here waits for him any more. The version stays, so a round in flight is not disturbed. */
export async function markSeen(familyId: string, id: string) {
  const s = await loadSession(familyId, id);
  if (s?.awaits) await save(familyId, { ...s, awaits: undefined }, s.updatedAt);
}

/** Pause: the current round finishes, no new round starts. */
export async function pauseSession(familyId: string, id: string) {
  const s = await loadSession(familyId, id);
  if (!s) throw new Error("Сесію не знайдено.");
  if (s.state !== "running") return s;
  const next: BrainstormSession = { ...s, state: "paused", pauseAt: s.round, note: "Пауза на твоє прохання.", updatedAt: new Date().toISOString() };
  // A round in flight keeps its answers and then respects the pause (see runRound).
  if (!(await save(familyId, next, s.updatedAt))) return pauseSession(familyId, id);
  return next;
}

/**
 * D-167 «Почати розробку»: Claude drafts the split of the agreed work between Claude Code and Codex,
 * GPT checks it and returns the agreed version (one fix round if the split still collides). The plan
 * is saved on the session and committed next to the transcript, where both agents read it.
 */
export async function planDevelopment(familyId: string, id: string): Promise<BrainstormSession> {
  const s = await loadSession(familyId, id);
  if (!s) throw new Error("Сесію не знайдено.");
  if (s.state === "running") throw new Error("Спершу дочекайтеся паузи або підсумку.");
  if (!s.summary) throw new Error("Спершу натисни «Підсумуй»: план будується з підсумку.");
  const base = devPlanPrompt(await withCase(s, id => loadSession(familyId, id)));
  const draft = await ask(familyId, id, "plan_draft", base, devPlanSchema);
  let cost = draft.costUsd;
  // D-178: Gemini (who writes no code) checks the architecture and method before anyone builds.
  const critique: ReviewBy[] = [];
  try {
    const g = await ask(familyId, id, "gemini", planCritiquePrompt(base, draft.result), reviewSchema, "plan_critique");
    cost += g.costUsd;
    critique.push({ ...g.result, by: "gemini", model: g.model, costUsd: g.costUsd });
  } catch (e) { console.error("brainstorm plan critique failed", e); }
  const critiqueText = critique.length ? `\n\nЗауваження Gemini до архітектури й методу (врахуй обґрунтовані, у notes скажи, що змінив):\n${JSON.stringify(critique[0]!.findings)}` : "";
  let review = await ask(familyId, id, "plan_review", `${base}\n\nЧернетка плану від Claude:\n${JSON.stringify(draft.result)}${critiqueText}`, devPlanSchema);
  cost += review.costUsd;
  const problems = planProblems(review.result);
  if (problems.length) {
    const again = await ask(familyId, id, "plan_review", `${base}\n\nПлан після перевірки:\n${JSON.stringify(review.result)}\n\nУ плані є проблеми: ${problems.join("; ")}. Виправ їх і поверни остаточний план.`, devPlanSchema);
    cost += again.costUsd;
    if (planProblems(again.result).length < problems.length) review = again;
  }
  const plan: DevPlan = { ...review.result, drafter: draft.model, reviewer: review.model, costUsd: round6(cost), createdAt: new Date().toISOString(), critique };
  // The plan is already paid for, so an answer or decision saved meanwhile must not throw it away.
  return published(await change(familyId, id, cur => approveBySelf({ ...cur, devPlan: { ...plan, autoReview: cur.devPlan?.autoReview ?? true }, costUsd: round6(cur.costUsd + cost) }, new Date().toISOString())));
}
