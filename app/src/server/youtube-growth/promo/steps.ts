import "server-only";
import type { z } from "zod";
import { PROMO_STOP_USD, type Kind, type PromoCheck, type PromoRun, type PromoStep } from "@/lib/youtube-growth/contracts";
import { leftForAlex, type QualityKind, type QualityReview, type StoredResearch } from "@/lib/quality";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { seededRoute, type Model } from "@/server/ai/seeded-route";
import { AiNotConfiguredError, BudgetBlockedError, ProviderError } from "@/server/ai/types";
import { forFamily } from "@/server/db/family-scope";
import type { JobHandler, JobOutcome, JobRow } from "@/server/jobs/runner";
import { promptSection } from "@/server/prompt-sections";
import { ownerRules } from "@/server/quality/rules";
import { GrowthAuthError } from "../auth/google";

/** What every run of the team shares: one `jobs` row, one saved step at a time, one stop on money. */
export const FILE = "marketing_team.md", REVIEW_SEARCHES = 3;
const GPT: Model = { provider: "openai", model: "gpt-5.4" }, OPUS: Model = { provider: "anthropic", model: "claude-opus-5-5" };
const STEP_MS = 170_000;
/** A second reading costs about as much as the first, so it needs room under the stop. */
export const RECHECK_BELOW_USD = PROMO_STOP_USD - 0.3;
export const quality = (kind: Kind): QualityKind => kind === "adult" ? "adult_course" : "youtube";
export type Provider = Model["provider"];

export interface StepState {
  by: string; wishes: string; skill: string; step: PromoStep; spentUsd: number; models: PromoRun["models"];
  brief: StoredResearch | null; author: Provider; dropped: string[]; review: QualityReview | null; check: PromoCheck | null; taken: string[]; error: PromoRun["error"];
}
export const newRun = (by: string, wishes: string): StepState => ({ by, wishes, skill: promptSection(FILE, "version"), step: "research", spentUsd: 0, models: [], brief: null, author: "openai", dropped: [], review: null, check: null, taken: [], error: null });
export const failed = (error: { code?: string } | null) => { if (error) { console.error(`growth promo: ${error.code ?? "unknown"}`); throw new GrowthAuthError("storage_unavailable"); } };
export const stateOf = (status: string) => status === "done" ? "ready" as const : status === "failed" ? "failed" as const : "working" as const;

/** The part of the answer that is the same for every run. */
export function toCommon(s: StepState, status: string) {
  const state = stateOf(status);
  const left = s.check === "open" && s.review ? (leftForAlex(s.review).length ? leftForAlex(s.review) : s.review.issues.filter(i => i.severity !== "minor")).map(i => `${i.where}: ${i.problem}`) : [];
  return {
    state, step: s.step, wishes: s.wishes, spentUsd: s.spentUsd, skill: s.skill, models: s.models, check: s.check, taken: s.taken,
    sources: state === "ready" ? (s.brief?.sources ?? []).filter(x => /^https?:\/\//.test(x.url)).slice(0, 10) : [],
    report: s.check === "none" || s.check === "fixed" ? "" : s.review?.report ?? "", remarks: [...left, ...s.dropped.map(d => `Відкинуто: ${d}`)], error: state === "failed" ? s.error ?? "failed" as const : null,
  };
}

/** One paid answer. `role` is the section of the skill, `name` is how the cost is booked. */
export async function askRole<T>(familyId: string, kind: Kind, id: string, role: string, name: string, schema: z.ZodType<T>, input: unknown) {
  const route = await seededRoute(familyId, name, { primary: GPT, fallback: OPUS, maxTokens: 8000 }, 120_000);
  const answer = await callStructured(name, {
    system: `${promptSection(FILE, role)}\n\n${promptSection(FILE, kind)}\n\n${await ownerRules(familyId, [quality(kind)])}`, prompt: JSON.stringify(input).slice(0, 80_000), schema,
  }, { familyId, ref: { table: "jobs", id } }, { ...defaultRouterDeps, loadRoute: async () => route });
  return { draft: schema.parse(answer.result), author: answer.model.provider as Provider, model: `${answer.model.provider}/${answer.model.model}`, costUsd: answer.costUsd };
}
export const material = (b: StoredResearch | null) => b && { summary: b.summary, must: b.must, facts: b.facts, corrections: b.corrections, doNotStateAsCertain: b.doubtful, sources: b.sources };
export const remarksOf = (s: StepState) => [...(s.review?.issues ?? []).map(i => ({ where: i.where, problem: i.problem, fix: i.fix })), ...s.dropped.map(d => ({ where: d, problem: "відкинуто автоматичною перевіркою", fix: "виправ або прибери" }))];

export const save = async (job: Pick<JobRow, "id" | "family_id" | "type">, payload: StepState) => { failed((await forFamily(job.family_id).update("jobs", { payload }).eq("id", job.id).eq("type", job.type)).error); };
export async function markTaken(familyId: string, type: string, id: string, mark: string) {
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("id", id).eq("type", type).maybeSingle<{ payload: StepState }>();
  failed(error);
  if (data && !data.payload.taken.includes(mark)) await save({ id, family_id: familyId, type }, { ...data.payload, taken: [...data.payload.taken, mark] });
}

/** `advance` does one step; `close` turns a draft already paid for into a result without any new payment, or gives null when there is no draft. */
export function stepHandler<S extends StepState>(work: { advance: (job: JobRow, s: S) => Promise<{ next: S; done: boolean }>; close: (job: JobRow, s: S) => Promise<S | null> }): JobHandler & { run: (job: JobRow, ctx: { deadline: number }) => Promise<JobOutcome> } {
  return {
    async run(job, ctx) {
      const state = job.payload as unknown as S;
      // `check` is saved together with the last result, so a finished run claimed again only closes.
      if (state.check) return;
      // A step cut off by the hosting would otherwise be paid for again and again.
      if (job.attempts > 2) throw new AiNotConfiguredError("promo_step_cut_off");
      if (ctx.deadline - Date.now() < STEP_MS) return { requeue: true, delaySeconds: 15 };
      // One stop before every paid step. A written draft is still checked by the rules and shown, with the mark that nobody reviewed it.
      if (state.spentUsd >= PROMO_STOP_USD) {
        const closed = await work.close(job, state);
        if (!closed) throw new AiNotConfiguredError("promo_stop");
        return save(job, { ...closed, check: "none" });
      }
      const { next, done } = await work.advance(job, state);
      await save(job, next);
      if (!done) return { requeue: true, resetAttempts: true };
    },
    isRetryable: e => !(e instanceof BudgetBlockedError || e instanceof AiNotConfiguredError || (e instanceof ProviderError && !e.retryable)),
    onGiveUp: async (job, e) => {
      // Read again: the steps already paid for stay in the row.
      const { data } = await forFamily(job.family_id).select("jobs", "payload").eq("id", job.id).maybeSingle<{ payload: S }>();
      if (data) await save(job, { ...data.payload, error: data.payload.spentUsd >= PROMO_STOP_USD ? "limit" : e instanceof BudgetBlockedError ? "budget" : e instanceof ProviderError && e.code === "quota" ? "money" : "failed" });
    },
  };
}
/** Moves a run to its next step, or ends it on the step it is at. */
export function mover<S extends StepState>(s: S) {
  const at = (change: Partial<S>, step: PromoStep, paid?: { costUsd: number; model: string }) => ({ done: false, next: { ...s, ...change, step, ...(paid ? { spentUsd: s.spentUsd + paid.costUsd, models: [...s.models, { step: s.step, model: paid.model }] } : {}) } as S });
  const over = (r: { next: S }, change: Partial<S>) => ({ done: true, next: { ...r.next, ...change, step: s.step } as S });
  return { at, over };
}
