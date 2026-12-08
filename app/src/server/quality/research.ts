import "server-only";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { seededRoute, type Model } from "@/server/ai/seeded-route";
import type { ModelRoute } from "@/server/ai/types";
import { promptSection } from "@/server/prompt-sections";
import { keepFoundSources, researchBriefSchema, type QualityKind, type StoredResearch } from "@/lib/quality";
import { ownerRules } from "./rules";

/**
 * D-175: request analysis + online research before any generator writes (decks, courses, series,
 * YouTube texts). GPT-5.4 with OpenAI's web search finds how leading programmes teach the topic and
 * checks the key facts; only URLs the search really returned are kept. Claude is the reserve (then
 * without the web, and the brief says so). About $0.15–0.30 per call (≤ 8 searches at $0.01 plus tokens).
 */
export const RESEARCH_ROLE = "quality.research";
const GPT: Model = { provider: "openai", model: "gpt-5.4" };
const OPUS: Model = { provider: "anthropic", model: "claude-opus-5-5" };
export const RESEARCH_ROUTE = { primary: GPT, fallback: OPUS, maxTokens: 14000 };
export const RESEARCH_SEARCHES = 8;

export interface ResearchRequest {
  kind: QualityKind;
  /** What Alex asked for: the topic or title. */
  title: string;
  /** His wishes and remarks — the highest priority. */
  notes?: string | null;
  /** Who it is for, when known (e.g. "11–12 років"). */
  audience?: string | null;
  subject?: string | null;
  /** The material already at hand (fact sheet, outline, textbook excerpt), trimmed. */
  material?: unknown;
  /** Where the cost is booked (`ai_calls.ref`). */
  ref?: { table: string; id: string };
}

/** The family's research route with the web switched on (an edited `model_routes` row keeps its models). */
export async function researchRoute(familyId: string): Promise<ModelRoute> {
  const route = await seededRoute(familyId, RESEARCH_ROLE, RESEARCH_ROUTE);
  return { ...route, params: { ...route.params, web_search: route.params.web_search ?? { max_calls: RESEARCH_SEARCHES } } };
}

export async function researchBrief(familyId: string, request: ResearchRequest, route?: ModelRoute): Promise<StoredResearch> {
  const use = route ?? await researchRoute(familyId);
  const answer = await callStructured(RESEARCH_ROLE, {
    system: `${promptSection("quality.md", "research")}\n\n${await ownerRules(familyId, [request.kind])}`,
    prompt: JSON.stringify({
      kind: request.kind, title: request.title, notes: request.notes ?? "", audience: request.audience ?? "", subject: request.subject ?? "",
      material: request.material ?? null,
    }).slice(0, 60000),
    schema: researchBriefSchema,
  }, { familyId, ...(request.ref ? { ref: request.ref } : {}) }, { ...defaultRouterDeps, loadRoute: async () => use });
  const brief = keepFoundSources(researchBriefSchema.parse(answer.result), answer.sources);
  return { ...brief, model: `${answer.model.provider}/${answer.model.model}`, costUsd: answer.costUsd, at: new Date().toISOString() };
}
