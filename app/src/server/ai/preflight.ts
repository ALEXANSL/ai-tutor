import { LIGHT_MODEL } from "./model-upgrades";
import type { ModelPrice, ModelRoute, PromptContent } from "./types";

export type Work = "title-pair" | "video-description" | "short-summary";

export function routine(role: string, work: Work | undefined, system: string, prompt: PromptContent) {
  if (!work || typeof prompt !== "string" || !prompt.trim()) return false;
  const size = system.length + prompt.length;
  if (role === "brainstorm.summary") return work === "short-summary" && size <= 6000;
  return role === "youtube.description" && (
    (work === "title-pair" && size <= 12000) || (work === "video-description" && size <= 6000)
  );
}

// Only downshift reviewed text workloads. No cross-provider transfer or premium retry.
export async function economicalRoute(route: ModelRoute, price: (provider: string, model: string) => Promise<ModelPrice | null>) {
  if (route.primary_provider !== "openai" || route.params.web_search ||
      !/^(?:gpt-5\.4|gpt-6(?:\.\d+)?-(?:astra|sol))$/u.test(route.primary_model)) return route;
  if (route.economy_provider && route.economy_provider !== "openai") return route;
  const model = route.economy_model ?? LIGHT_MODEL;
  if (model !== LIGHT_MODEL) return route;
  const [base, small] = await Promise.all([price("openai", route.primary_model), price("openai", model)]);
  if (!base || !small) return route;
  const valid = (n: number) => Number.isFinite(n) && n >= 0;
  if (![base.input_usd_per_mtok, base.output_usd_per_mtok, small.input_usd_per_mtok, small.output_usd_per_mtok].every(valid) ||
      small.input_usd_per_mtok >= base.input_usd_per_mtok || small.output_usd_per_mtok >= base.output_usd_per_mtok) return route;
  return {
    ...route, primary_model: model, fallback_provider: null, fallback_model: null,
    params: { ...route.params, effort: "none" as const },
  };
}
