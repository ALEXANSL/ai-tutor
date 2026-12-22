import type { ModelPrice, ModelRef, ModelRoute } from "./types";

/**
 * D-252 (2026-12-22): OpenAI switches off models that `model_routes` rows still name:
 * every Speech API model on 2027-01-06, gpt-4.1-mini on 2027-01-14, whisper-1 on 2027-02-26
 * (dates: docs/03, taken from the official `openai` SDK). Rows are upgraded when they are read, so
 * rows seeded earlier, by SQL or by the parent keep working without a data migration.
 */
export const GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";
export const LIGHT_MODEL = "gpt-6-luna";
export const TRANSCRIBE_MODEL = "gpt-transcribe";

const REPLACED: Record<string, ModelRef> = {
  "openai/gpt-4.1-mini": { provider: "openai", model: LIGHT_MODEL },
  "openai/whisper-1": { provider: "openai", model: TRANSCRIBE_MODEL },
  "openai/tts-1": { provider: "gemini", model: GEMINI_TTS_MODEL },
  "openai/tts-1-hd": { provider: "gemini", model: GEMINI_TTS_MODEL },
  "openai/gpt-4o-mini-tts": { provider: "gemini", model: GEMINI_TTS_MODEL },
};

/** Used only while `model_prices` has no row for the model, so a call is never recorded as free. */
const PRICES: Record<string, ModelPrice> = {
  [`openai/${LIGHT_MODEL}`]: { input_usd_per_mtok: 0.1, output_usd_per_mtok: 0.5, cache_read_usd_per_mtok: 0.01, cache_write_usd_per_mtok: null },
  // $0.0045 per minute; input tokens = audio seconds.
  [`openai/${TRANSCRIBE_MODEL}`]: { input_usd_per_mtok: 75, output_usd_per_mtok: 0, cache_read_usd_per_mtok: null, cache_write_usd_per_mtok: null },
  // $18 per 1M audio tokens from 2027-01-01, up to 32 tokens a second, about 14 characters a second; input tokens = characters.
  [`gemini/${GEMINI_TTS_MODEL}`]: { input_usd_per_mtok: 42, output_usd_per_mtok: 0, cache_read_usd_per_mtok: null, cache_write_usd_per_mtok: null },
};

export const knownPrice = (provider: string, model: string): ModelPrice | null => PRICES[`${provider}/${model}`] ?? null;

type RouteModels = Partial<Omit<ModelRoute, "economy_provider" | "fallback_provider">> & {
  primary_provider: string; primary_model: string; economy_provider?: string | null; fallback_provider?: string | null;
};
/** Works on a whole route and on the few columns the «Бюджет і моделі» page reads. */
export function upgradeRoute<T extends RouteModels>(route: T): T {
  const next = { ...route, params: { ...route.params } } as unknown as ModelRoute;
  let changed = false;
  for (const slot of ["primary", "fallback", "escalation", "economy"] as const) {
    const replacement = REPLACED[`${next[`${slot}_provider`]}/${next[`${slot}_model`]}`];
    if (!replacement) continue;
    changed = true;
    next[`${slot}_provider`] = replacement.provider;
    next[`${slot}_model`] = replacement.model;
  }
  if (!changed) return route;
  // A reserve that became the same model as the main one is no reserve.
  if (next.fallback_provider === next.primary_provider && next.fallback_model === next.primary_model) next.fallback_provider = next.fallback_model = null;
  // gpt-4.1-mini did not reason; luna's default effort would eat the small output limits of these roles.
  if (next.primary_model === LIGHT_MODEL) next.params.effort ??= "none";
  return next as unknown as T;
}
