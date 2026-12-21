import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { forFamily } from "@/server/db/family-scope";
import { AiNotConfiguredError, type ModelRoute } from "./types";

export type Model = { provider: "anthropic" | "openai" | "gemini"; model: string };

const PRICES = [
  { provider: "openai", model: "gpt-5.4", input_usd_per_mtok: 2.5, output_usd_per_mtok: 15, cache_read_usd_per_mtok: 0.25, notes: "GPT-5.4 <=272K tokens; docs/03." },
  { provider: "anthropic", model: "claude-opus-5-5", input_usd_per_mtok: 4, output_usd_per_mtok: 20, cache_read_usd_per_mtok: 0.2, notes: "docs/03 2.1" },
  // D-250 (Alex 2026-12-21): the newest top model writes the news video; developers.openai.com/docs/models/gpt-6-astra.
  { provider: "openai", model: "gpt-6-astra", input_usd_per_mtok: 10, output_usd_per_mtok: 50, cache_read_usd_per_mtok: 1, notes: "GPT-6 Astra <=272K tokens, D-250." },
  { provider: "gemini", model: "gemini-3.1-flash-lite", input_usd_per_mtok: 0.25, output_usd_per_mtok: 1.5, notes: "Workshop source and design, docs/03." },
];

/** Seeds a family's route for `role` once (an edited `model_routes` row wins) and reads it back. */
export async function seededRoute(familyId: string, role: string, plan: { primary: Model; fallback: Model; maxTokens: number }, timeoutMs = 170_000): Promise<ModelRoute> {
  const db = createServiceClient();
  const prices = await db.from("model_prices").upsert(PRICES, { onConflict: "provider,model", ignoreDuplicates: true });
  if (prices.error) throw new AiNotConfiguredError("deck_team_price");
  const seeded = await db.from("model_routes").upsert({
    family_id: familyId, role,
    primary_provider: plan.primary.provider, primary_model: plan.primary.model,
    fallback_provider: plan.fallback.provider, fallback_model: plan.fallback.model,
    params: { max_tokens: plan.maxTokens, effort: "medium", timeout_ms: timeoutMs, budget_policy: "primary" },
  }, { onConflict: "family_id,role", ignoreDuplicates: true });
  if (seeded.error) throw new AiNotConfiguredError("deck_team_route");
  const { data, error } = await forFamily(familyId).select("model_routes", "*").eq("role", role).maybeSingle<ModelRoute>();
  if (error || !data) throw new AiNotConfiguredError("deck_team_route_read");
  // Rows seeded before D-145 hold smaller output limits; a longer deck needs at least the plan's.
  const maxTokens = Math.max(Number(data.params?.max_tokens) || 0, plan.maxTokens);
  // D-212: likewise, an old row's shorter time limit never undercuts the plan's.
  const timeout = Math.max(Number(data.params?.timeout_ms) || 0, timeoutMs);
  return { ...data, params: { ...data.params, max_tokens: maxTokens, timeout_ms: timeout } };
}

