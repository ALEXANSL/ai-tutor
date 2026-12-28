import "server-only";
import { economicalRoute, routine, type Work } from "./preflight";
import type { z } from "zod";
import { estimateCostUsd, fallbackOf, selectModel } from "./policy";
import { anthropicStructured, anthropicVisionStructured } from "./providers/anthropic";
import { openaiEmbed, openaiStructured, openaiTranscribe } from "./providers/openai";
import { elevenlabsTts } from "./providers/elevenlabs";
import { geminiTts } from "./providers/gemini-tts";
import * as store from "./store";
import {
  AiNotConfiguredError,
  BudgetBlockedError,
  BackgroundResponsePending,
  ProviderError,
  type AudioResult,
  type BudgetState,
  type CallContext,
  type CallRecord,
  type ModelPrice,
  type ModelRef,
  type ModelRoute,
  type PromptContent,
  type RouteParams,
  type Usage,
  type VisionDocument,
  type WebSource,
} from "./types";

/**
 * Model router (docs/02 6, ADR-004). The ONLY way code calls an AI model:
 * role → model from `model_routes`, budget rules, fallback to the reserve
 * provider, and a cost record for every call (NFR-COST-4). Server-only.
 */

/** Provider adapters: adding a provider = adding an entry here (ADR-004). */
export interface ProviderAdapters {
  structured: Record<
    string,
    (req: { model: string; system: string; onDelta?: (text: string) => void; prompt: PromptContent; schema: z.ZodType; params: RouteParams }) => Promise<{
      data: unknown;
      usage: Usage;
      /** D-175: pages found or cited when the route allows `web_search`. */
      sources?: WebSource[];
    }>
  >;
  embed: Record<
    string,
    (req: { model: string; texts: string[]; dimensions?: number; timeoutMs?: number }) => Promise<{
      vectors: number[][];
      usage: Usage;
    }>
  >;
  /** Structured output with page images/PDF attached (D-54: `ocr_page` role). */
  vision: Record<
    string,
    (req: {
      model: string;
      system: string;
      prompt: string;
      schema: z.ZodType;
      params: RouteParams;
      documents: VisionDocument[];
    }) => Promise<{ data: unknown; usage: Usage }>
  >;
  /** Text-to-speech (role `passive_narration`, ADR-025) — not the tutor's live voice (ADR-006). */
  audio: Record<
    string,
    (req: { model: string; text: string; voiceId?: string; instructions?: string; params: RouteParams }) => Promise<{ data: AudioResult; usage: Usage }>
  >;
  transcription?: Record<string, (req: { model: string; audio: File; params: RouteParams }) => Promise<{ data: string; usage: Usage }>>;
}

export interface RouterDeps {
  loadRoute(familyId: string, role: string): Promise<ModelRoute | null>;
  getBudgetState(familyId: string): Promise<BudgetState>;
  loadPrice(provider: string, model: string): Promise<ModelPrice | null>;
  recordCall(familyId: string, call: CallRecord): Promise<void>;
  notifyFallback(familyId: string, role: string, from: string, to: string): Promise<void>;
  providers: ProviderAdapters;
  now(): number;
}

export const defaultRouterDeps: RouterDeps = {
  loadRoute: store.loadRoute,
  getBudgetState: store.getBudgetState,
  loadPrice: store.loadPrice,
  recordCall: store.recordCall,
  notifyFallback: store.notifyFallback,
  providers: {
    structured: { anthropic: (req) => anthropicStructured(req), openai: (req) => openaiStructured(req) },
    embed: { openai: (req) => openaiEmbed(req) },
    vision: { anthropic: (req) => anthropicVisionStructured(req), openai: (req) => openaiStructured(req) },
    // D-252: OpenAI's Speech API closes on 2027-01-06, so it is no longer an audio provider.
    audio: { elevenlabs: (req) => elevenlabsTts(req), gemini: (req) => geminiTts(req) },
    transcription: { openai: (req) => openaiTranscribe(req) },
  },
  now: () => Date.now(),
};

export interface RoutedResult<T> {
  result: T;
  model: ModelRef;
  costUsd: number;
  fallbackUsed: boolean;
  /** D-175: web pages the model found or cited (only for routes with `web_search`). */
  sources?: WebSource[];
}

async function routed<T>(
  role: string,
  kind: keyof ProviderAdapters,
  ctx: CallContext,
  deps: RouterDeps,
  run: (model: ModelRef, params: RouteParams) => Promise<{ value: T; usage: Usage; sources?: WebSource[] }>,
  simple = false,
): Promise<RoutedResult<T>> {
  const original = await deps.loadRoute(ctx.familyId, role);
  if (!original) throw new AiNotConfiguredError(`no model route for role "${role}"`);
  const state = await deps.getBudgetState(ctx.familyId);
  const route = simple && original.role === role && !ctx.escalate && (state === "normal" || state === "warned")
    ? await economicalRoute(original, (provider, model) => deps.loadPrice(provider, model))
    : original;
  const choice = selectModel(route, state, ctx);
  if (!choice.ok) throw new BudgetBlockedError(choice.reason, role);

  const attempt = async (model: ModelRef, fallbackUsed: boolean) => {
    if (!deps.providers[kind]?.[model.provider]) {
      throw new AiNotConfiguredError(`provider "${model.provider}" is not supported for ${kind}`);
    }
    const started = deps.now();
    const base = {
      role,
      provider: model.provider,
      model: model.model,
      fallback_used: fallbackUsed,
      ...(ctx.ref ? { ref_table: ctx.ref.table, ref_id: ctx.ref.id } : {}),
      ...(ctx.sessionId ? { session_id: ctx.sessionId } : {}),
      // ADR-023 §Частина 1.5: tags this call as belonging to a
      // `library.warm_topic` background job, for the daily warm-up budget.
      ...(ctx.jobId ? { job_id: ctx.jobId } : {}),
    };
    try {
      const { value, usage, sources } = await run(model, fallbackUsed ? original.params : route.params);
      const price = await deps.loadPrice(model.provider, model.model);
      if (!price) {
        // 2026-10-01 incident: a missing `model_prices` row silently made
        // EVERY call to that model look free (`estimateCostUsd` returns 0
        // for `price === null`) — confirmed root cause of a real gap
        // between this app's cost dashboard and the family's actual
        // provider bills (`lesson_review`'s `gpt-5.6-sol` had no price row
        // since the role was created). A loud log is the minimum fix so
        // this is never silently invisible again — it does NOT recover the
        // already-lost tracking for past calls, and does not replace
        // actually adding the missing price row.
        console.error(`model_prices missing for ${model.provider}/${model.model} (role "${role}") — this call's cost_usd will be recorded as 0, NOT actually free`);
      }
      const costUsd = estimateCostUsd(price, usage);
      await deps.recordCall(ctx.familyId, {
        ...base,
        status: "ok",
        // ADR-033 (tracking gap fix): cache-write tokens are billed at their
        // own (higher) rate and now stored in their own column — no longer
        // folded into `input_tokens` before the write, so a later per-role
        // token-usage read can tell a cache write apart from ordinary input.
        input_tokens: usage.inputTokens,
        output_tokens: usage.outputTokens,
        cached_input_tokens: usage.cachedInputTokens ?? 0,
        cache_write_tokens: usage.cacheWriteTokens ?? 0,
        cost_usd: costUsd,
        latency_ms: deps.now() - started,
      });
      return { result: value, model, costUsd, fallbackUsed, ...(sources ? { sources } : {}) };
    } catch (e) {
      if (e instanceof BackgroundResponsePending) throw e;
      if (!(e instanceof AiNotConfiguredError)) {
        await deps.recordCall(ctx.familyId, {
          ...base,
          status: "error",
          input_tokens: 0,
          output_tokens: 0,
          cached_input_tokens: 0,
          cache_write_tokens: 0,
          cost_usd: 0,
          latency_ms: deps.now() - started,
          error: (e as Error).message.slice(0, 300),
        });
      }
      throw e;
    }
  };

  try {
    return await attempt(choice.model, false);
  } catch (e) {
    const fb = fallbackOf(route, choice.model);
    const worthFallback = e instanceof ProviderError || e instanceof AiNotConfiguredError;
    // 2026-12-09: a fallback this kind of call cannot use (e.g. Gemini for narration audio) must not
    // hide the real reason (OpenAI out of money) behind "provider not supported".
    if (!fb || !worthFallback || !deps.providers[kind]?.[fb.provider]) throw e;
    let result: RoutedResult<T>;
    try {
      result = await attempt(fb, true);
    } catch (reserve) {
      // 2026-12-11: keep the main provider's error too, so "OpenAI is out of money" is not lost behind the reserve's failure.
      if (reserve instanceof Error && !("primaryError" in reserve)) Object.defineProperty(reserve, "primaryError", { value: e });
      throw reserve;
    }
    await deps.notifyFallback(ctx.familyId, role, choice.model.model, fb.model);
    return result;
  }
}

/** Structured JSON answer validated by a Zod schema. */
export async function callStructured<S extends z.ZodType>(
  role: string,
  req: { system: string; prompt: PromptContent; schema: S; work?: Work },
  ctx: CallContext,
  deps: RouterDeps = defaultRouterDeps,
): Promise<RoutedResult<z.infer<S>>> {
  return routed(role, "structured", ctx, deps, async (model, params) => {
    const { data, usage, sources } = await deps.providers.structured[model.provider]!({ model: model.model, system: req.system, prompt: req.prompt, schema: req.schema, params });
    return { value: data as z.infer<S>, usage, ...(sources ? { sources } : {}) };
  }, routine(role, req.work, req.system, req.prompt));
}

/** Structured JSON answer from a vision-capable model given page images/PDF (role `ocr_page`, D-54). */
export async function callVisionStructured<S extends z.ZodType>(
  role: string,
  req: { system: string; prompt: string; schema: S; documents: VisionDocument[] },
  ctx: CallContext,
  deps: RouterDeps = defaultRouterDeps,
): Promise<RoutedResult<z.infer<S>>> {
  return routed(role, "vision", ctx, deps, async (model, params) => {
    const { data, usage } = await deps.providers.vision[model.provider]!({ model: model.model, ...req, params });
    return { value: data as z.infer<S>, usage };
  });
}

/**
 * Passive narration audio for already-generated text (role `passive_narration`,
 * ADR-025 — reads a step's own text aloud, not the tutor's live voice). The
 * `/v1/audio/speech` endpoint has no token usage in its response, so the cost
 * estimate treats `text.length` (characters) as `inputTokens` against a price
 * row priced per-million-characters (see the S5 seed migration comment).
 */
export async function callAudio(
  role: string,
  req: { text: string; voiceId?: string; instructions?: string },
  ctx: CallContext,
  deps: RouterDeps = defaultRouterDeps,
): Promise<RoutedResult<AudioResult>> {
  return routed(role, "audio", ctx, deps, async (model, params) => {
    const { data } = await deps.providers.audio[model.provider]!({ model: model.model, ...req, params });
    // The TTS endpoint reports no per-call usage (see providers/openai.ts's
    // `openaiTts`) — character count stands in for `inputTokens` against the
    // per-million-character price row seeded for this role (S5 migration).
    return { value: data, usage: { inputTokens: req.text.length, outputTokens: 0 } };
  });
}

/** Embeddings for a batch of texts (role `embeddings`, docs/02 7.3). */
export async function embedTexts(
  texts: string[],
  ctx: CallContext,
  deps: RouterDeps = defaultRouterDeps,
): Promise<RoutedResult<number[][]>> {
  return routed("embeddings", "embed", ctx, deps, async (model, params) => {
    const { vectors, usage } = await deps.providers.embed[model.provider]!({
      model: model.model,
      texts,
      dimensions: params.dimensions,
      timeoutMs: params.timeout_ms,
    });
    return { value: vectors, usage };
  });
}

/** Voice transcription follows the same route, budget and cost record as every other model call. */
export async function transcribeAudio(audio: File, ctx: CallContext, deps: RouterDeps = defaultRouterDeps): Promise<RoutedResult<string> & { audioSeconds: number }> {
  let audioSeconds = 0;
  const result = await routed("voice_transcription", "transcription", ctx, deps, async (model, params) => {
    const { data, usage } = await deps.providers.transcription![model.provider]!({ model: model.model, audio, params });
    audioSeconds = usage.inputTokens;
    return { value: data, usage };
  });
  return { ...result, audioSeconds };
}

