import "server-only";
import { randomUUID } from "node:crypto";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { PROMO_STOP_USD, promoRunSchema, type Kind, type Promo, type PromoPlan, type PromoRun, type PromoStep } from "@/lib/youtube-growth/contracts";
import { leftForAlex, needsFix, type QualityKind, type QualityReview, type StoredResearch } from "@/lib/quality";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { seededRoute, type Model } from "@/server/ai/seeded-route";
import { AiNotConfiguredError, BudgetBlockedError, ProviderError } from "@/server/ai/types";
import { documentId } from "@/server/audiobooks/store";
import { forFamily } from "@/server/db/family-scope";
import { registerJobHandler, type JobOutcome, type JobRow } from "@/server/jobs/runner";
import { promptSection } from "@/server/prompt-sections";
import { researchBrief } from "@/server/quality/research";
import { reviewOutput, reviewRoute } from "@/server/quality/review";
import { ownerRules } from "@/server/quality/rules";
import type { Actor } from "../auth/flow";
import { GrowthAuthError } from "../auth/google";
import { recentCatalog } from "../catalog/known";
import { addVariant, channelOf, createAction, listActions } from "../editorial/actions";
import { changeTopic, createTopic, listTopics } from "../research/topics";
import { cleanPlan, draftSchema, isEmpty, type Draft, type Known } from "./plan";

/**
 * D-262: the marketing team (docs/marketing/team.md). One `jobs` row is one run: every step is saved
 * before the next one starts, so a restart never pays twice for finished work. It starts only from
 * the parent's button and never writes to YouTube. The models get our own titles and the parent's
 * wishes, and none of Google's numbers (docs/adr/youtube-growth.md, section 7).
 */
const rowType = (kind: Kind) => `youtube.promo.${kind}`, FILE = "marketing_team.md";
const GPT: Model = { provider: "openai", model: "gpt-5.4" }, OPUS: Model = { provider: "anthropic", model: "claude-opus-5-5" };
const TITLES = 150, REVIEW_SEARCHES = 3, STEP_MS = 170_000;
/** A second reading costs about as much as the first, so it needs room under the stop. */
const RECHECK_BELOW_USD = PROMO_STOP_USD - 0.3;
const quality = (kind: Kind): QualityKind => kind === "adult" ? "adult_course" : "youtube";

interface State {
  by: string; wishes: string; skill: string; step: PromoStep; spentUsd: number; models: PromoRun["models"];
  brief: StoredResearch | null; draft: Draft | null; author: Model["provider"]; plan: PromoPlan | null; dropped: string[]; review: QualityReview | null;
  check: PromoRun["check"]; taken: string[]; error: PromoRun["error"];
}
interface Row { id: string; status: string; created_at: string; payload: State }
const failed = (error: { code?: string } | null) => { if (error) { console.error(`growth promo: ${error.code ?? "unknown"}`); throw new GrowthAuthError("storage_unavailable"); } };

function toRun(row: Row, kind: Kind): PromoRun | null {
  const s = row.payload, state = row.status === "done" ? "ready" : row.status === "failed" ? "failed" : "working";
  const left = s.check === "open" && s.review ? (leftForAlex(s.review).length ? leftForAlex(s.review) : s.review.issues.filter(i => i.severity !== "minor")).map(i => `${i.where}: ${i.problem}`) : [];
  return promoRunSchema.safeParse({
    id: row.id, kind, state, step: s.step, at: new Date(row.created_at).toISOString(), wishes: s.wishes, spentUsd: s.spentUsd, skill: s.skill, models: s.models,
    plan: state === "ready" ? s.plan : null, sources: state === "ready" ? (s.brief?.sources ?? []).filter(x => /^https?:\/\//.test(x.url)).slice(0, 10) : [], check: s.check,
    report: s.check === "none" || s.check === "fixed" ? "" : s.review?.report ?? "", remarks: [...left, ...s.dropped.map(d => `Відкинуто: ${d}`)], taken: s.taken, error: state === "failed" ? s.error ?? "failed" : null,
  }).data ?? null;
}
async function rows(familyId: string, kind: Kind): Promise<PromoRun[]> {
  const { data, error } = await forFamily(familyId).select("jobs", "id,status,created_at,payload").eq("type", rowType(kind)).order("created_at", { ascending: false }).limit(10).returns<Row[]>();
  failed(error);
  return (data ?? []).flatMap(r => toRun(r, kind) ?? []);
}
export async function readPromo(familyId: string, kind: Kind): Promise<Promo> {
  if (!GROWTH_FLAGS.team) throw new GrowthAuthError("feature_off");
  const [latest = null, ...older] = await rows(familyId, kind);
  return { skill: promptSection(FILE, "version"), latest, previous: latest && latest.state !== "ready" ? older.find(r => r.state === "ready") ?? null : null };
}

export async function startPromo(actor: Actor, kind: Kind, wishes: string): Promise<Promo> {
  if (!GROWTH_FLAGS.team) throw new GrowthAuthError("feature_off");
  await channelOf(actor.familyId, kind);
  const payload: State = { by: actor.userId, wishes, skill: promptSection(FILE, "version"), step: "research", spentUsd: 0, models: [], brief: null, draft: null, author: "openai", plan: null, dropped: [], review: null, check: null, taken: [], error: null };
  // One running team per channel: the key is unique while the job is waiting or running.
  const { error } = await forFamily(actor.familyId).insert("jobs", { id: randomUUID(), type: rowType(kind), status: "queued", payload, dedupe_key: `promo:${kind}`, max_attempts: 2 });
  if (error?.code === "23505") throw new GrowthAuthError("already_running");
  failed(error);
  return readPromo(actor.familyId, kind);
}

/** What the team may see: our titles, open topics and the videos no decision is open for. */
async function knownOf(familyId: string, kind: Kind, brief: StoredResearch | null) {
  const [catalog, actions, topics] = await Promise.all([recentCatalog(familyId), listActions(familyId, kind), listTopics(familyId, kind)]);
  const ours = [...catalog.videos.values()].filter(v => v.kind === kind && v.title), busy = new Set(actions.filter(a => a.status !== "closed" && a.status !== "rejected").map(a => a.videoId));
  const free = ours.filter(v => v.type !== "short" && v.type !== "news" && !busy.has(v.videoId)).slice(-TITLES);
  const known: Known = { kind, candidates: new Map(free.map(v => [v.videoId, v.title])), videos: new Map(ours.map(v => [v.videoId, v.title])), sources: brief?.sources ?? [] };
  return { known, input: {
    candidates: free.map(v => ({ videoId: v.videoId, title: v.title, group: v.group ?? "", language: v.language })),
    otherVideos: ours.filter(v => !free.includes(v) && v.type !== "short").map(v => v.title).slice(-TITLES),
    openTopics: topics.filter(t => t.status !== "rejected").map(t => t.topic?.title ?? t.research.query).slice(0, 50),
  } };
}

async function write(role: "strategist" | "editor", familyId: string, kind: Kind, id: string, input: unknown) {
  const name = `youtube.promo.${role}`, route = await seededRoute(familyId, name, { primary: GPT, fallback: OPUS, maxTokens: 8000 }, 120_000);
  const answer = await callStructured(name, {
    system: `${promptSection(FILE, role)}\n\n${promptSection(FILE, kind)}\n\n${await ownerRules(familyId, [quality(kind)])}`, prompt: JSON.stringify(input).slice(0, 80_000), schema: draftSchema,
  }, { familyId, ref: { table: "jobs", id } }, { ...defaultRouterDeps, loadRoute: async () => route });
  return { draft: draftSchema.parse(answer.result), author: answer.model.provider as Model["provider"], model: `${answer.model.provider}/${answer.model.model}`, costUsd: answer.costUsd };
}
const material = (b: StoredResearch | null) => b && { summary: b.summary, must: b.must, facts: b.facts, corrections: b.corrections, doNotStateAsCertain: b.doubtful, sources: b.sources };

/** One step. The answer says what changed and whether the run is over. */
async function advance(familyId: string, kind: Kind, id: string, s: State): Promise<{ next: State; done: boolean }> {
  const at = (change: Partial<State>, step: PromoStep, paid?: { costUsd: number; model: string }) => ({ done: false, next: { ...s, ...change, step, ...(paid ? { spentUsd: s.spentUsd + paid.costUsd, models: [...s.models, { step: s.step, model: paid.model }] } : {}) } });
  const over = (r: ReturnType<typeof at>, change: Partial<State>) => ({ done: true, next: { ...r.next, ...change, step: s.step } });
  const notes = [promptSection(FILE, "research_task"), promptSection(FILE, kind), s.wishes && `Побажання власника: ${s.wishes}`].filter(Boolean).join("\n\n");
  switch (s.step) {
    case "research": {
      const brief = await researchBrief(familyId, { kind: quality(kind), title: kind === "kids" ? "Просування дитячого освітнього YouTube-каналу українською" : "Просування YouTube-каналу з курсами про ШІ для дорослих", notes, ref: { table: "jobs", id } });
      return at({ brief }, "strategy", brief);
    }
    case "strategy": {
      const { input } = await knownOf(familyId, kind, s.brief), w = await write("strategist", familyId, kind, id, { wishes: s.wishes, research: material(s.brief), ...input });
      return at({ draft: w.draft }, "editing", w);
    }
    case "editing": case "fix": {
      const { known, input } = await knownOf(familyId, kind, s.brief), again = s.step === "fix";
      const remarks = again ? [...(s.review?.issues ?? []).map(i => ({ where: i.where, problem: i.problem, fix: i.fix })), ...s.dropped.map(d => ({ where: d, problem: "відкинуто автоматичною перевіркою", fix: "виправ або прибери" }))] : [];
      let w: Awaited<ReturnType<typeof write>>;
      try { w = await write("editor", familyId, kind, id, { wishes: s.wishes, research: material(s.brief), candidates: input.candidates, plan: s.draft, remarks }); }
      catch (e) { if (!again) throw e; console.error("growth promo fix", (e as Error).name); return over(at({}, s.step), { check: s.review ? "open" : "none" }); }
      const { plan, dropped } = cleanPlan(w.draft, known), r = at({ draft: w.draft, author: w.author, plan, dropped }, again ? "recheck" : isEmpty(plan) ? "fix" : "review", w);
      if (r.next.spentUsd >= (again ? RECHECK_BELOW_USD : PROMO_STOP_USD) || (again && isEmpty(plan))) return over(r, { check: again && s.review ? "fixed" : "none" });
      return r;
    }
    case "review": case "recheck": {
      const again = s.step === "recheck";
      try {
        const { known } = await knownOf(familyId, kind, s.brief), route = await reviewRoute(familyId, s.author);
        const checked = await reviewOutput(familyId, { kind: quality(kind), title: "План просування YouTube-каналу", notes: `${promptSection(FILE, "review_task")}\n\n${notes}`, brief: s.brief, author: s.author, ref: { table: "jobs", id },
          output: { plan: s.plan, ourVideos: [...known.videos.values()].slice(-TITLES) } }, { ...route, params: { ...route.params, web_search: { max_calls: REVIEW_SEARCHES } } });
        const r = at({ review: checked.review }, "fix", checked);
        if (!needsFix(checked.review)) return over(r, { check: "passed" });
        return again || r.next.spentUsd >= PROMO_STOP_USD ? over(r, { check: "open" }) : r;
      } catch (e) {
        // The plan is already paid for. It is shown with an honest mark that nobody checked it.
        console.error("growth promo review", (e as Error).name);
        return over(at({}, s.step), { check: again && s.review ? "fixed" : "none" });
      }
    }
  }
}

const save = async (job: Pick<JobRow, "id" | "family_id" | "type">, payload: State) => { failed((await forFamily(job.family_id).update("jobs", { payload }).eq("id", job.id).eq("type", job.type)).error); };

export async function runPromo(job: JobRow, ctx: { deadline: number }): Promise<JobOutcome> {
  const state = job.payload as unknown as State, kind: Kind = job.type === rowType("adult") ? "adult" : "kids";
  // `check` is saved together with the last result, so a finished run claimed again only closes.
  if (state.check) return;
  // A step cut off by the hosting would otherwise be paid for again and again.
  if (job.attempts > 2) throw new AiNotConfiguredError("promo_step_cut_off");
  if (ctx.deadline - Date.now() < STEP_MS) return { requeue: true, delaySeconds: 15 };
  // One stop before every paid step. A written draft is still checked by the rules and shown, with the mark that nobody reviewed it.
  if (state.spentUsd >= PROMO_STOP_USD) {
    if (!state.draft) throw new AiNotConfiguredError("promo_stop");
    return save(job, { ...state, ...cleanPlan(state.draft, (await knownOf(job.family_id, kind, state.brief)).known), check: "none" });
  }
  const { next, done } = await advance(job.family_id, kind, job.id, state);
  await save(job, next);
  if (!done) return { requeue: true, resetAttempts: true };
}
export function registerPromoJobs(): void {
  for (const kind of ["kids", "adult"] as const) registerJobHandler(rowType(kind), {
    run: runPromo,
    isRetryable: e => !(e instanceof BudgetBlockedError || e instanceof AiNotConfiguredError || (e instanceof ProviderError && !e.retryable)),
    onGiveUp: async (job, e) => {
      // Read again: the steps already paid for stay in the row.
      const { data } = await forFamily(job.family_id).select("jobs", "payload").eq("id", job.id).maybeSingle<{ payload: State }>();
      if (data) await save(job, { ...data.payload, error: data.payload.spentUsd >= PROMO_STOP_USD ? "limit" : e instanceof BudgetBlockedError ? "budget" : e instanceof ProviderError && e.code === "quota" ? "money" : "failed" });
    },
  });
}

/** Moves one proposal to «Теми» or «Рішення» as a draft. The keys come from the run, so pressing twice makes one. */
export async function takePromo(actor: Actor, kind: Kind, input: { run: string; item: "topic" | "video"; index: number }): Promise<Promo> {
  const { familyId } = actor, run = (await rows(familyId, kind)).find(r => r.id === input.run), mark = `${input.item}:${input.index}`, key = documentId(`${input.run}:${mark}`);
  if (!run?.plan) throw new GrowthAuthError("not_found");
  if (input.item === "topic") {
    const t = run.plan.topics[input.index];
    if (!t) throw new GrowthAuthError("not_found");
    const card = await createTopic(actor, kind, { key, research: { query: t.query, language: t.language, region: "Інтернет", day: run.at.slice(0, 10), source: "Команда просування (ШІ)", url: t.source, note: t.why, estimate: false } });
    if (card.status === "note" && !card.topic) await changeTopic(actor, kind, card.id, { version: card.version, to: "draft", topic: { title: t.title, audience: t.audience, difference: t.difference, goal: t.goal, check: t.check, owner: "Тато" } });
  } else {
    const v = run.plan.videos[input.index];
    if (!v) throw new GrowthAuthError("not_found");
    let action = await createAction(actor, kind, { key, videoId: v.videoId, plan: { field: v.field, check: v.check, goal: "impressionsCtr", guard: "averageViewDuration", days: 28, stop: "Повернути попередній вигляд, якщо відео почнуть закривати помітно раніше." } });
    const contents = v.field === "title" ? v.titles.map(text => ({ field: "title" as const, text, why: v.why }))
      : [{ field: "thumbnail" as const, brief: v.brief, alt: v.alt, source: "Нова картинка за цим описом, без чужих фото", why: v.why, rights: true as const }];
    for (const [i, content] of contents.entries()) if (action.status === "draft" && !action.variants.some(x => x.slot === i + 1)) action = await addVariant(actor, kind, action.id, { version: action.version, slot: i + 1, content });
  }
  const scope = forFamily(familyId), { data, error } = await scope.select("jobs", "payload").eq("id", run.id).eq("type", rowType(kind)).maybeSingle<{ payload: State }>();
  failed(error);
  if (data && !data.payload.taken.includes(mark)) await save({ id: run.id, family_id: familyId, type: rowType(kind) }, { ...data.payload, taken: [...data.payload.taken, mark] });
  return readPromo(familyId, kind);
}
