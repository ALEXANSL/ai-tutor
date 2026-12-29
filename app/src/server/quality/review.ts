import "server-only";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { seededRoute, type Model } from "@/server/ai/seeded-route";
import type { ModelRoute } from "@/server/ai/types";
import { promptSection } from "@/server/prompt-sections";
import { briefForAuthor, leftForAlex, MAX_FIX_ROUNDS, needsFix, qualityReviewSchema, type QualityKind, type QualityReview, type StoredResearch } from "@/lib/quality";
import { ownerRules } from "./rules";

/**
 * D-175: the universal independent reviewer. It checks any result against Alex's request and
 * wishes, his stored rules, the research brief and the facts (with web search), and returns
 * concrete fixes. `reviewAndFix` runs the review → fix loop by itself within MAX_FIX_ROUNDS; Alex
 * gets only the short report and whatever is still left. The reviewer is GPT when the author is
 * Claude, and Claude otherwise, so nobody checks their own work.
 */
export const REVIEW_ROLE = "quality.review";
const GPT: Model = { provider: "openai", model: "gpt-5.4" };
const OPUS: Model = { provider: "anthropic", model: "claude-opus-5-5" };
export const REVIEW_SEARCHES = 5;

export interface ReviewRequest {
  kind: QualityKind;
  title: string;
  notes?: string | null;
  audience?: string | null;
  brief?: StoredResearch | null;
  /** The author's own text the work is based on; without it the reviewer takes quotes from it for inventions (D-264). */
  material?: string | null;
  /** The result to check (JSON-friendly; trimmed to ~90k characters). */
  output: unknown;
  /** The provider that wrote it, so the reviewer is a different one. */
  author?: "openai" | "anthropic" | "gemini";
  ref?: { table: string; id: string };
}

export async function reviewRoute(familyId: string, author?: ReviewRequest["author"]): Promise<ModelRoute> {
  const route = await seededRoute(familyId, REVIEW_ROLE, { primary: GPT, fallback: OPUS, maxTokens: 10000 });
  const swap = author === "openai" && route.primary_provider === "openai" && route.fallback_provider && route.fallback_model;
  const picked = swap
    ? { ...route, primary_provider: route.fallback_provider!, primary_model: route.fallback_model!, fallback_provider: route.primary_provider, fallback_model: route.primary_model }
    : route;
  return { ...picked, params: { ...picked.params, web_search: picked.params.web_search ?? { max_calls: REVIEW_SEARCHES } } };
}

export async function reviewOutput(familyId: string, request: ReviewRequest, route?: ModelRoute) {
  const use = route ?? await reviewRoute(familyId, request.author);
  const answer = await callStructured(REVIEW_ROLE, {
    system: `${promptSection("quality.md", "review")}\n\n${await ownerRules(familyId, [request.kind])}`,
    prompt: JSON.stringify({
      request: { kind: request.kind, title: request.title, notes: request.notes ?? "", audience: request.audience ?? "" },
      brief: briefForAuthor(request.brief),
      ...(request.material ? { material: request.material.slice(0, 40000), materialComplete: request.material.length <= 40000 } : {}),
      output: request.output,
    }).slice(0, 90000),
    schema: qualityReviewSchema,
  }, { familyId, ...(request.ref ? { ref: request.ref } : {}) }, { ...defaultRouterDeps, loadRoute: async () => use });
  return { review: qualityReviewSchema.parse(answer.result), model: `${answer.model.provider}/${answer.model.model}`, costUsd: answer.costUsd };
}

export interface QualityRound { round: number; verdict: QualityReview["verdict"]; scores: QualityReview["scores"]; report: string; issues: number; model: string }
export interface QualityOutcome<T> {
  output: T;
  rounds: QualityRound[];
  /** Issues still open after the last allowed round — the only thing Alex needs to look at. */
  forAlex: QualityReview["issues"];
  report: string;
  costUsd: number;
}

/**
 * For short, single-call work (YouTube texts, a scenario script, a course plan): review, let the
 * author fix it, review again — at most `maxRounds` fixes. Never throws on a failed review: the work
 * goes on (set-and-forget, studio-autonomy) and the report says the check did not run.
 */
export async function reviewAndFix<T>(familyId: string, request: Omit<ReviewRequest, "output">, first: T,
  fix: (output: T, review: QualityReview) => Promise<T>, maxRounds = MAX_FIX_ROUNDS): Promise<QualityOutcome<T>> {
  let output = first, cost = 0;
  const rounds: QualityRound[] = [];
  for (let round = 1; ; round++) {
    let checked: Awaited<ReturnType<typeof reviewOutput>>;
    try { checked = await reviewOutput(familyId, { ...request, output }); }
    catch (error) {
      console.error("quality review failed", (error as Error).message);
      return { output, rounds, forAlex: [], report: rounds.length ? rounds.at(-1)!.report : "Автоматична перевірка якості цього разу не відбулася.", costUsd: cost };
    }
    cost += checked.costUsd;
    const { review } = checked;
    rounds.push({ round, verdict: review.verdict, scores: review.scores, report: review.report, issues: review.issues.length, model: checked.model });
    if (!needsFix(review)) return { output, rounds, forAlex: [], report: review.report, costUsd: cost };
    if (round > maxRounds) return { output, rounds, forAlex: leftForAlex(review), report: review.report, costUsd: cost };
    try { output = await fix(output, review); }
    catch (error) {
      console.error("quality fix failed", (error as Error).message);
      return { output, rounds, forAlex: leftForAlex(review), report: review.report, costUsd: cost };
    }
  }
}
