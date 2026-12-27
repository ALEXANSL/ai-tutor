import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { estimateCostUsd, fallbackOf, selectModel } from "./policy";
import { callAudio, callStructured, callVisionStructured, embedTexts, type RouterDeps } from "./router";
import { BudgetBlockedError, ProviderError, type CallRecord, type ModelRoute } from "./types";

const route = (over: Partial<ModelRoute> = {}): ModelRoute => ({
  role: "indexing_structure",
  primary_provider: "anthropic",
  primary_model: "claude-opus-5-5",
  fallback_provider: null,
  fallback_model: null,
  escalation_provider: null,
  escalation_model: null,
  economy_provider: null,
  economy_model: null,
  params: { budget_policy: "defer" },
  ...over,
});

describe("selectModel (docs/02 6.2)", () => {
  it("uses the primary model in normal and warned states", () => {
    for (const s of ["normal", "warned"] as const) {
      expect(selectModel(route(), s, {})).toEqual({
        ok: true,
        model: { provider: "anthropic", model: "claude-opus-5-5" },
        tier: "primary",
      });
    }
  });

  it("blocks everything but safety at 110 %", () => {
    expect(selectModel(route(), "hard_stop", {})).toEqual({ ok: false, reason: "hard_stop" });
    expect(selectModel(route({ role: "safety_moderator" }), "hard_stop", {}).ok).toBe(true);
  });

  it("defers indexing in budget mode (US-11.5 KP-6, US-2.6 KP-5)", () => {
    expect(selectModel(route(), "budget", {})).toEqual({ ok: false, reason: "deferred" });
  });

  it("switches to the economy model in budget mode, but lets a running session finish", () => {
    const r = route({ economy_provider: "google", economy_model: "eco", params: {} });
    expect(selectModel(r, "budget", {})).toMatchObject({ tier: "economy", model: { model: "eco" } });
    expect(selectModel(r, "budget", { sessionStartedBeforeBudget: true })).toMatchObject({ tier: "primary" });
  });

  it("uses primary in budget mode when the policy is 'primary' and there is no economy model", () => {
    expect(selectModel(route({ params: { budget_policy: "primary" } }), "budget", {})).toMatchObject({
      tier: "primary",
    });
  });

  it("escalates only on request and never in budget mode", () => {
    const r = route({ escalation_provider: "anthropic", escalation_model: "big", params: {} });
    expect(selectModel(r, "normal", { escalate: true })).toMatchObject({ tier: "escalation" });
    expect(selectModel(r, "budget", { escalate: true })).toMatchObject({ tier: "primary" });
  });

  it("has no fallback when it is missing or identical", () => {
    expect(fallbackOf(route(), { provider: "anthropic", model: "claude-opus-5-5" })).toBeNull();
    const r = route({ fallback_provider: "anthropic", fallback_model: "claude-opus-5-5" });
    expect(fallbackOf(r, { provider: "anthropic", model: "claude-opus-5-5" })).toBeNull();
  });
});

describe("estimateCostUsd (ADR-012)", () => {
  const opus = { input_usd_per_mtok: 4, output_usd_per_mtok: 20, cache_read_usd_per_mtok: 0.2, cache_write_usd_per_mtok: null };

  it("prices input, output and cached tokens", () => {
    expect(estimateCostUsd(opus, { inputTokens: 1_000_000, outputTokens: 0 })).toBe(4);
    expect(estimateCostUsd(opus, { inputTokens: 50_000, outputTokens: 5_000 })).toBeCloseTo(0.3, 6);
    expect(estimateCostUsd(opus, { inputTokens: 0, outputTokens: 0, cachedInputTokens: 1_000_000 })).toBeCloseTo(0.2);
    // cache writes default to 1.25 × input
    expect(estimateCostUsd(opus, { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 1_000_000 })).toBeCloseTo(5);
  });

  /**
   * ADR-033: a realistic `lesson_generation` revision pass — a small dynamic
   * (uncached) input alongside a large cache-read prefix and one cache-write
   * elsewhere in the same call — sums the four components correctly. Kept
   * as its own case so a future change to any one rate can't silently break
   * the total without a test failing.
   */
  it("sums input + cache read + cache write + output for one call (ADR-033)", () => {
    const usage = { inputTokens: 300, outputTokens: 800, cachedInputTokens: 9000, cacheWriteTokens: 400 };
    const expected = (300 * 4 + 9000 * 0.2 + 400 * 5 + 800 * 20) / 1_000_000;
    expect(estimateCostUsd(opus, usage)).toBeCloseTo(expected, 9);
  });

  it("prices embeddings", () => {
    const emb = { input_usd_per_mtok: 0.13, output_usd_per_mtok: 0, cache_read_usd_per_mtok: null, cache_write_usd_per_mtok: null };
    expect(estimateCostUsd(emb, { inputTokens: 200_000, outputTokens: 0 })).toBeCloseTo(0.026, 6);
  });

  it("returns 0 when the price is unknown", () => {
    expect(estimateCostUsd(null, { inputTokens: 5, outputTokens: 5 })).toBe(0);
  });
});

function deps(over: Partial<RouterDeps> = {}): RouterDeps & { calls: CallRecord[]; fallbacks: string[] } {
  const calls: CallRecord[] = [];
  const fallbacks: string[] = [];
  let t = 1000;
  return {
    calls,
    fallbacks,
    loadRoute: async (_f, role) => route({ role, params: {} }),
    getBudgetState: async () => "normal",
    loadPrice: async () => ({ input_usd_per_mtok: 4, output_usd_per_mtok: 20, cache_read_usd_per_mtok: null, cache_write_usd_per_mtok: null }),
    recordCall: async (_f, c) => {
      calls.push(c);
    },
    notifyFallback: async (_f, role, from, to) => {
      fallbacks.push(`${role}:${from}->${to}`);
    },
    providers: {
      structured: {
        anthropic: async () => ({ data: { ok: true }, usage: { inputTokens: 1000, outputTokens: 100 } }),
      },
      embed: {
        openai: async ({ texts }) => ({ vectors: texts.map(() => [0.1, 0.2]), usage: { inputTokens: 10, outputTokens: 0 } }),
      },
      vision: {
        anthropic: async () => ({ data: { ok: true }, usage: { inputTokens: 1000, outputTokens: 100 } }),
      },
      audio: {
        openai: async () => ({ data: { audioBase64: "AAAA", mimeType: "audio/mpeg" }, usage: { inputTokens: 0, outputTokens: 0 } }),
      },
    },
    now: () => (t += 50),
    ...over,
  };
}

const schema = z.object({ ok: z.boolean() });
const ctx = { familyId: "fam-1", ref: { table: "materials", id: "00000000-0000-0000-0000-000000000001" } };

describe("callStructured / embedTexts (router)", () => {
  it("records role, model, tokens, cost and the ref of every call (NFR-COST-4)", async () => {
    const d = deps();
    const res = await callStructured("indexing_structure", { system: "s", prompt: "p", schema }, ctx, d);
    expect(res.result).toEqual({ ok: true });
    expect(res.costUsd).toBeCloseTo(0.006, 6);
    expect(d.calls).toHaveLength(1);
    expect(d.calls[0]).toMatchObject({
      role: "indexing_structure",
      provider: "anthropic",
      model: "claude-opus-5-5",
      status: "ok",
      input_tokens: 1000,
      output_tokens: 100,
      ref_table: "materials",
      fallback_used: false,
    });
    expect(d.calls[0]!.latency_ms).toBeGreaterThan(0);
  });

  /**
   * ADR-033 (tracking gap fix): `cache_write_tokens` gets its own column
   * instead of being folded into `input_tokens` before the DB write —
   * `input_tokens` must stay exactly what the provider reported as ordinary
   * input, with the cache-write count recorded alongside it, not added in.
   */
  it("records cache_write_tokens separately, without folding it into input_tokens (ADR-033)", async () => {
    const d = deps();
    d.providers.structured.anthropic = async () => ({
      data: { ok: true },
      usage: { inputTokens: 200, outputTokens: 50, cachedInputTokens: 9000, cacheWriteTokens: 1500 },
    });
    await callStructured("indexing_structure", { system: "s", prompt: "p", schema }, ctx, d);
    expect(d.calls[0]).toMatchObject({
      input_tokens: 200,
      cached_input_tokens: 9000,
      cache_write_tokens: 1500,
    });
  });

  it("falls back to the reserve provider, records both calls and tells the parent (US-13.2)", async () => {
    const d = deps({
      loadRoute: async (_f, role) =>
        route({ role, params: {}, fallback_provider: "backup", fallback_model: "backup-model" }),
    });
    d.providers.structured.anthropic = async () => {
      throw new ProviderError("anthropic error 529", "anthropic", 529, true);
    };
    d.providers.structured.backup = async () => ({ data: { ok: true }, usage: { inputTokens: 1, outputTokens: 1 } });
    const res = await callStructured("indexing_structure", { system: "s", prompt: "p", schema }, ctx, d);
    expect(res.fallbackUsed).toBe(true);
    expect(d.calls.map((c) => [c.model, c.status])).toEqual([
      ["claude-opus-5-5", "error"],
      ["backup-model", "ok"],
    ]);
    expect(d.fallbacks).toEqual(["indexing_structure:claude-opus-5-5->backup-model"]);
  });

  it("throws the provider error when there is no fallback", async () => {
    const d = deps();
    d.providers.structured.anthropic = async () => {
      throw new ProviderError("boom", "anthropic", 500, true);
    };
    await expect(callStructured("x", { system: "s", prompt: "p", schema }, ctx, d)).rejects.toBeInstanceOf(ProviderError);
    expect(d.calls[0]).toMatchObject({ status: "error", cost_usd: 0 });
  });

  it("refuses deferred calls in budget mode without calling the provider", async () => {
    const provider = vi.fn();
    const d = deps({
      getBudgetState: async () => "budget",
      loadRoute: async (_f, role) => route({ role, params: { budget_policy: "defer" } }),
    });
    d.providers.structured.anthropic = provider;
    await expect(callStructured("indexing_structure", { system: "s", prompt: "p", schema }, ctx, d)).rejects.toBeInstanceOf(
      BudgetBlockedError,
    );
    expect(provider).not.toHaveBeenCalled();
    expect(d.calls).toHaveLength(0);
  });

  it("embeds a batch through the embeddings route", async () => {
    const d = deps({
      loadRoute: async () =>
        route({ role: "embeddings", primary_provider: "openai", primary_model: "text-embedding-3-large", params: { dimensions: 1536 } }),
    });
    const res = await embedTexts(["a", "b"], ctx, d);
    expect(res.result).toHaveLength(2);
    expect(d.calls[0]).toMatchObject({ role: "embeddings", provider: "openai", input_tokens: 10 });
  });

  it("fails clearly when the role has no route", async () => {
    const d = deps({ loadRoute: async () => null });
    await expect(embedTexts(["a"], ctx, d)).rejects.toThrow(/no model route/);
  });

  it("calls the vision provider with the documents and records the call under its own role (D-54 ocr_page)", async () => {
    const d = deps({ loadRoute: async () => route({ role: "ocr_page", primary_provider: "anthropic", primary_model: "claude-sonnet-5", params: {} }) });
    const documents = [{ mediaType: "application/pdf" as const, data: "QkFTRTY0" }];
    const res = await callVisionStructured("ocr_page", { system: "s", prompt: "p", schema, documents }, ctx, d);
    expect(res.result).toEqual({ ok: true });
    expect(d.calls[0]).toMatchObject({ role: "ocr_page", provider: "anthropic", model: "claude-sonnet-5" });
  });

  it("calls the audio provider and costs the call by character count (US-6.16, ADR-025 passive_narration)", async () => {
    const d = deps({
      loadRoute: async () => route({ role: "passive_narration", primary_provider: "openai", primary_model: "gpt-4o-mini-tts", params: {} }),
    });
    const res = await callAudio("passive_narration", { text: "абвгд" }, ctx, d);
    expect(res.result).toEqual({ audioBase64: "AAAA", mimeType: "audio/mpeg" });
    expect(d.calls[0]).toMatchObject({ role: "passive_narration", provider: "openai", model: "gpt-4o-mini-tts", input_tokens: 5, output_tokens: 0 });
  });

  it("keeps the real error when the fallback cannot make audio (2026-12-09: OpenAI out of money, Gemini fallback)", async () => {
    const quota = new ProviderError("openai tts error 429: insufficient_quota", "openai", 429, false, "quota");
    const d = deps({
      loadRoute: async () => route({ role: "passive_narration", primary_provider: "openai", primary_model: "gpt-4o-mini-tts", fallback_provider: "gemini", fallback_model: "gemini-tts", params: {} }),
    });
    d.providers.audio = { openai: async () => { throw quota; } };
    await expect(callAudio("passive_narration", { text: "абв" }, ctx, d)).rejects.toBe(quota);
  });
});

describe("web search cost (D-175)", () => {
  it("adds $0.01 per search, even when the token price is unknown", () => {
    expect(estimateCostUsd(null, { inputTokens: 10, outputTokens: 10, webSearches: 3 })).toBe(0.03);
    expect(estimateCostUsd({ input_usd_per_mtok: 1, output_usd_per_mtok: 0, cache_read_usd_per_mtok: null, cache_write_usd_per_mtok: null }, { inputTokens: 1_000_000, outputTokens: 0, webSearches: 2 })).toBe(1.02);
  });
});

it("keeps the configured reserve and its effort after a Luna 429", async () => {
  const d = deps({
    loadRoute: async (_, role) => route({ role, primary_provider: "openai", primary_model: "gpt-5.4",
      fallback_provider: "anthropic", fallback_model: "reserve", params: { effort: "medium" } }),
    loadPrice: async (_, model) => ({
      input_usd_per_mtok: model === "gpt-6-luna" ? 1 : 5,
      output_usd_per_mtok: model === "gpt-6-luna" ? 2 : 10,
      cache_read_usd_per_mtok: null, cache_write_usd_per_mtok: null,
    }),
  });
  d.providers.structured.openai = async ({ model, params }) => {
    expect(model).toBe("gpt-6-luna");
    expect(params.effort).toBe("none");
    throw new ProviderError("busy", "openai", 429, true);
  };
  d.providers.structured.anthropic = async ({ params }) => {
    expect(params.effort).toBe("medium");
    return { data: { ok: true }, usage: { inputTokens: 12, outputTokens: 5 } };
  };
  const answer = await callStructured("youtube.description", { system: "s", prompt: "p", work: "title-pair", schema }, ctx, d);
  expect(answer.fallbackUsed).toBe(true);
  expect(d.calls.map(c => c.model)).toEqual(["gpt-6-luna", "reserve"]);
});
