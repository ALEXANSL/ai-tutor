import { expect, it } from "vitest";
import { knownPrice, upgradeRoute } from "./model-upgrades";
import type { ModelRoute } from "./types";

const route = (over: Partial<ModelRoute>): ModelRoute => ({ role: "r", primary_provider: "openai", primary_model: "gpt-5.4", fallback_provider: null, fallback_model: null, escalation_provider: null, escalation_model: null, economy_provider: null, economy_model: null, params: {}, ...over });

it("replaces every model OpenAI switches off in January–February 2027 with one that has a price", () => {
  for (const [model, provider, next] of [["gpt-4.1-mini", "openai", "gpt-6-luna"], ["whisper-1", "openai", "gpt-transcribe"], ["tts-1", "gemini", "gemini-3.8-flash-tts"], ["tts-1-hd", "gemini", "gemini-3.8-flash-tts"], ["gpt-4o-mini-tts", "gemini", "gemini-3.8-flash-tts"]] as const) {
    expect(upgradeRoute(route({ primary_model: model }))).toMatchObject({ primary_provider: provider, primary_model: next });
    expect(knownPrice(provider, next)!.input_usd_per_mtok).toBeGreaterThan(0);
  }
});

it("drops a reserve equal to the main model, keeps other reserves and leaves current models alone", () => {
  expect(upgradeRoute(route({ primary_model: "gpt-4o-mini-tts", fallback_provider: "gemini", fallback_model: "gemini-3.8-flash-tts" }))).toMatchObject({ primary_provider: "gemini", fallback_provider: null, fallback_model: null });
  const old = route({ primary_model: "gpt-4.1-mini", fallback_provider: "anthropic", fallback_model: "claude-sonnet-5", params: { max_tokens: 2000 } });
  expect(upgradeRoute(old)).toMatchObject({ fallback_model: "claude-sonnet-5", params: { max_tokens: 2000, effort: "none" } });
  expect(old.params).toEqual({ max_tokens: 2000 });
  const current = route({});
  expect(upgradeRoute(current)).toBe(current);
});
