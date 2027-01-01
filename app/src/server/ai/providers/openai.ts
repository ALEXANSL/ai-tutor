import { responsesBody } from "@/lib/mia-stream";
import { stripOpenAiTracking } from "@/lib/public-web";
import "server-only";
import { parseStructuredOutput, structuredIssuePaths } from "@/server/ai/structured-repair";
import { z } from "zod";
import { getServerSecret } from "../../env";
import { BackgroundResponsePending, AiNotConfiguredError, ProviderError, type AudioResult, type PromptContent, type RouteParams, type Usage, type VisionDocument, type WebSource } from "../types";

export interface EmbedRequest {
  model: string;
  texts: string[];
  dimensions?: number;
  timeoutMs?: number;
}

export interface EmbedResult {
  vectors: number[][];
  usage: Usage;
}

const ENDPOINT = "https://api.openai.com/v1/embeddings";
const RESPONSES_ENDPOINT = "https://api.openai.com/v1/responses";
const MODERATIONS_ENDPOINT = "https://api.openai.com/v1/moderations";

export interface OmniModerationResult {
  flagged: boolean;
  categories: string[];
}

/**
 * ADR-009 layer 1: OpenAI `omni-moderation` — free, fast, general categories
 * (self-harm, violence, …). Not routed through `model_routes` (it is not a
 * model choice, it is a fixed classifier endpoint always called first) and
 * not billed (docs/02 7.3: "$0"); a failure here never blocks layer 2 or the
 * child's reply — the caller treats a thrown error as "not flagged by layer
 * 1" and still runs the Haiku classifier (ADR-009: three providers in the
 * chain, one being down never stops moderation).
 */
export async function openaiModerate(text: string, fetchImpl: typeof fetch = fetch): Promise<OmniModerationResult> {
  const key = getServerSecret("OPENAI_API_KEY");
  if (!key) throw new AiNotConfiguredError("OPENAI_API_KEY is not set");
  let res: Response;
  try {
    res = await fetchImpl(MODERATIONS_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: "omni-moderation-latest", input: text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    throw new ProviderError(`openai network error: ${(e as Error).name}`, "openai", null, true);
  }
  if (!res.ok) {
    const retryable = res.status === 429 || res.status >= 500;
    throw new ProviderError(`openai moderations error ${res.status}`, "openai", res.status, retryable);
  }
  const body = (await res.json()) as {
    results?: { flagged?: boolean; categories?: Record<string, boolean> }[];
  };
  const result = body.results?.[0];
  const categories = Object.entries(result?.categories ?? {})
    .filter(([, v]) => v)
    .map(([k]) => k);
  return { flagged: result?.flagged ?? false, categories };
}

/**
 * OpenAI embeddings (docs/02 7.3: text-embedding-3-large, 1536 dimensions).
 * Paid API — data is not used for training (NFR-PRIV-1, docs/02 7.1).
 */
export async function openaiEmbed(req: EmbedRequest, fetchImpl: typeof fetch = fetch): Promise<EmbedResult> {
  const key = getServerSecret("OPENAI_API_KEY");
  if (!key) throw new AiNotConfiguredError("OPENAI_API_KEY is not set");
  if (req.texts.length === 0) return { vectors: [], usage: { inputTokens: 0, outputTokens: 0 } };

  let res: Response;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: req.model,
        input: req.texts,
        encoding_format: "float",
        ...(req.dimensions ? { dimensions: req.dimensions } : {}),
      }),
      signal: AbortSignal.timeout(req.timeoutMs ?? 60_000),
    });
  } catch (e) {
    throw new ProviderError(`openai network error: ${(e as Error).name}`, "openai", null, true);
  }
  if (!res.ok) {
    const retryable = res.status === 429 || res.status >= 500;
    const failure = await openaiFailure(res);
    throw new ProviderError(`openai embeddings error ${res.status}${failure.code ? `: ${failure.code}` : ""}`, "openai", res.status, retryable && !failure.quota, failure.quota ? "quota" : undefined);
  }
  const body = (await res.json()) as {
    data?: { index: number; embedding: number[] }[];
    usage?: { prompt_tokens?: number };
  };
  const data = [...(body.data ?? [])].sort((a, b) => a.index - b.index);
  if (data.length !== req.texts.length) {
    throw new ProviderError("openai embeddings: unexpected response size", "openai", res.status, true);
  }
  return {
    vectors: data.map((d) => d.embedding),
    usage: { inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: 0 },
  };
}

export interface OpenAiStructuredRequest<S extends z.ZodType> {
  onDelta?: (text: string) => void;
  model: string;
  system: string;
  /**
   * ADR-033: the shared `ProviderAdapters.structured` router type also
   * allows a cacheable block list (used today only for the Anthropic-routed
   * `lesson_generation` role). OpenAI has no `cache_control` concept — a
   * block list is flattened to plain text below; caching there is unaffected
   * either way (ADR-033: OpenAI caches automatically on an identical prefix,
   * no code change needed).
   */
  prompt: PromptContent;
  schema: S;
  params: RouteParams;
  documents?: VisionDocument[];
}

export interface OpenAiStructuredResult<T> {
  data: T;
  usage: Usage;
  /** D-175: pages the web search returned or the answer cited (only when `params.web_search`). */
  sources?: WebSource[];
  openedPages?: string[];
}

/**
 * OpenAI Structured Outputs are "strict": every object needs
 * `additionalProperties: false` and every declared property listed in
 * `required` (optional fields are expressed as `type: [T, "null"]`, already
 * how zod v4's `.nullable()`/`.optional()` come out of `z.toJSONSchema`).
 * This walks the schema zod produced and only adds what strict mode needs —
 * it does not change field types.
 */
function toStrictJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toStrictJsonSchema);
  if (!node || typeof node !== "object") return node;
  const obj = { ...(node as Record<string, unknown>) };
  for (const [k, v] of Object.entries(obj)) obj[k] = toStrictJsonSchema(v);
  // Strict mode refuses `default`; every field is required anyway.
  if (typeof obj.type === "string") delete obj.default;
  if (obj.type === "object" || obj.properties) {
    obj.additionalProperties = false;
    const props = (obj.properties ?? {}) as Record<string, unknown>;
    obj.required = Object.keys(props);
  }
  return obj;
}

/**
 * One structured (JSON-schema) call to an OpenAI model via the Responses API
 * (`lesson_review`, ADR-022: the required *different provider* from Claude,
 * which does `lesson_planning`/`lesson_generation`). Uses `fetch` directly,
 * like `openaiEmbed` above — no OpenAI SDK dependency needed for one call
 * shape, and it keeps this adapter mockable the same way in tests.
 */
/**
 * D-253: with `service_tier: "flex"` the call costs half as much but may be slow or refused when the
 * tier is busy. A refusal (not billed) is repeated at once on the standard tier. A timeout is not:
 * the time budget is spent, so the caller's ordinary retry decides.
 */
async function requestOpenAiStructured<S extends z.ZodType>(
  req: OpenAiStructuredRequest<S>,
  fetchImpl: typeof fetch = fetch,
  background = false,
): Promise<{ body: OpenAiResponseBody; status: number }> {
  if (req.params.service_tier !== "flex" || background) return sendOpenAiStructured(req, fetchImpl, background, false);
  const started = Date.now();
  try {
    return await sendOpenAiStructured(req, fetchImpl, false, true);
  } catch (e) {
    const refused = e instanceof ProviderError && e.status !== null && e.code === "http" && (e.status === 429 || e.status === 400 || e.status >= 500);
    const left = (req.params.timeout_ms ?? 120_000) - (Date.now() - started);
    if (!refused || left < 30_000) throw e;
    console.warn(`openai flex tier refused (${(e as ProviderError).status}), using the standard tier`);
    return sendOpenAiStructured({ ...req, params: { ...req.params, timeout_ms: left } }, fetchImpl, false, false);
  }
}

async function sendOpenAiStructured<S extends z.ZodType>(
  req: OpenAiStructuredRequest<S>,
  fetchImpl: typeof fetch,
  background: boolean,
  flex: boolean,
): Promise<{ body: OpenAiResponseBody; status: number }> {
  const key = getServerSecret("OPENAI_API_KEY");
  if (!key) throw new AiNotConfiguredError("OPENAI_API_KEY is not set");

  const jsonSchema = toStrictJsonSchema(z.toJSONSchema(req.schema, { target: "draft-7", io: "output" }));
  const input = typeof req.prompt === "string" ? req.prompt : req.prompt.map((b) => b.text).join("\n\n");

  let res: Response;
  try {
    res = await fetchImpl(RESPONSES_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        ...(background ? {background: true, store: true} : {}),
        ...(req.onDelta ? { stream: true, store: false } : {}),
        ...(flex ? { service_tier: "flex" } : {}),
        model: req.model,
        instructions: req.system,
        input: req.documents?.length ? [{ role: "user", content: [
          { type: "input_text", text: input },
          ...req.documents.map((document, index) => document.mediaType === "application/pdf"
            ? { type: "input_file", filename: `textbook-page-${index + 1}.pdf`, file_data: `data:application/pdf;base64,${document.data}` }
            : { type: "input_image", image_url: `data:${document.mediaType};base64,${document.data}` }),
        ] }] : input,
        ...(req.params.effort ? { reasoning: { effort: req.params.effort === "xhigh" || req.params.effort === "max" ? "high" : req.params.effort } } : {}),
        max_output_tokens: req.params.max_tokens ?? 16000,
        // D-175: the model may look things up on the web (OpenAI `web_search`, $10 per 1,000 searches).
        ...(req.params.web_search ? { tools: [{ type: "web_search" }], max_tool_calls: Math.max(1, Math.min(20, req.params.web_search.max_calls)), include: ["web_search_call.action.sources"] } : {}),
        text: { format: { type: "json_schema", name: "response", strict: true, schema: jsonSchema } },
      }),
      signal: AbortSignal.timeout(req.params.timeout_ms ?? 120_000),
    });
  } catch (e) {
    throw new ProviderError("openai request did not complete", "openai", null, true, ["TimeoutError", "AbortError"].includes((e as Error).name) ? "timeout" : "network");
  }
  if (!res.ok) {
    const retryable = res.status === 429 || res.status >= 500;
    const failure = await openaiFailure(res);
    if (failure.quota) throw new ProviderError(`openai responses error ${res.status}: ${failure.code}`, "openai", res.status, false, "quota");
    const code: "http" | "invalid_schema" = failure.code === "invalid_json_schema" ? "invalid_schema" : "http";
    throw new ProviderError(`openai responses error ${res.status}${failure.code ? `: ${failure.code}` : ""}`, "openai", res.status, retryable, code);
  }
  try {
    const body: unknown = req.onDelta && res.body ? await responsesBody(res.body, req.onDelta) : await res.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("invalid body");
    return { body: body as OpenAiResponseBody, status: res.status };
  } catch (error) { throw new ProviderError("openai response body unreadable", "openai", res.status, true, ["TimeoutError", "AbortError"].includes((error as Error).name) ? "timeout" : "response_body"); }
}

export interface OpenAiResponseBody {
  id?: string;
  status?: string;
  /** The tier that really served the call; the price follows it, not the request. */
  service_tier?: string;
  output_text?: string;
  output?: {
    type?: string;
    status?: string;
    content?: { type: string; text?: string; annotations?: { type?: string; url?: string; title?: string }[] }[];
    action?: { type?: string; url?: string | null; sources?: { url?: string; title?: string }[] };
  }[];
  usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } };
}

export type OpenAiCapturedFailureCode = "STUDIO-AI-INCOMPLETE" | "STUDIO-AI-REFUSAL" | "STUDIO-AI-JSON" | "STUDIO-AI-OUTPUT-SCHEMA" | "STUDIO-AI-NO-OUTPUT" | "STUDIO-AI-RESPONSE-STATE";
export interface OpenAiCapturedResult { result: unknown; failure?: { code: OpenAiCapturedFailureCode; paths: string[] } }

/** Studio-only: retain usable HTTP response and known usage before rejecting content. */
export async function openaiStructuredCaptured<S extends z.ZodType>(req: OpenAiStructuredRequest<S>, fetchImpl: typeof fetch = fetch, background = false): Promise<OpenAiStructuredResult<OpenAiCapturedResult>> {
  const { body, status } = await requestOpenAiStructured(req, fetchImpl, background);
  if (background && ["in_progress","queued"].includes(body.status ?? "") && /^resp_[a-zA-Z0-9_-]+$/.test(body.id ?? "")) throw new BackgroundResponsePending(body.id!);
  return captureStructuredBody(body, status, req.schema);
}

/**
 * D-237 (2026-12-21): a long web-search answer (the weekly AI news search) runs in OpenAI background
 * mode, so it never hits our function's time limit: this starts it and returns the response id.
 */
export async function startOpenAiBackground<S extends z.ZodType>(req: OpenAiStructuredRequest<S>, fetchImpl: typeof fetch = fetch): Promise<string> {
  const { body } = await requestOpenAiStructured({ ...req, params: { ...req.params, timeout_ms: 60_000 } }, fetchImpl, true);
  if (/^resp_[a-zA-Z0-9_-]+$/.test(body.id ?? "")) return body.id!;
  throw new ProviderError("openai background response had no id", "openai", null, true, "response_body");
}

/** D-237: the background answer started above — still pending, or its JSON, usage and web sources. */
export async function retrieveOpenAiWebAnswer(id: string, schema: z.ZodType, fetchImpl: typeof fetch = fetch): Promise<{ pending: string } | { ended: string } | (OpenAiStructuredResult<OpenAiCapturedResult> & { sources: WebSource[] })> {
  if (!/^resp_[a-zA-Z0-9_-]+$/.test(id)) throw new Error("openai response id is invalid");
  const key = getServerSecret("OPENAI_API_KEY");
  if (!key) throw new AiNotConfiguredError("OPENAI_API_KEY is not set");
  let response: Response;
  try {
    // 2026-12-28: without `include` a retrieved response carries no web_search_call sources (only the
    // answer's own citations, which a JSON answer often lacks), so every candidate looked unfound and
    // the issue for 21–27 Dec was held with 0 news. The create call's `include` is not remembered.
    response = await fetchImpl(RESPONSES_ENDPOINT + "/" + id + "?include[]=web_search_call.action.sources", { headers: { authorization: "Bearer " + key }, signal: AbortSignal.timeout(20000), cache: "no-store" });
  } catch { throw new ProviderError("OpenAI retrieval interrupted", "openai", null, true, "network"); }
  if (!response.ok) throw new ProviderError(`OpenAI retrieval failed ${response.status}`, "openai", response.status, response.status === 429 || response.status >= 500, "http");
  let body: OpenAiResponseBody;
  try { body = await response.json(); } catch { throw new ProviderError("OpenAI retrieval interrupted", "openai", null, true, "network"); }
  if (body.id !== id) throw new Error("openai response id mismatch");
  if (body.status === "queued" || body.status === "in_progress") return { pending: body.status };
  // A response that ended without an answer and without usage (failed, cancelled) can only be started again.
  if (["failed", "cancelled", "expired"].includes(body.status ?? "") && typeof body.usage?.input_tokens !== "number") return { ended: body.status! };
  const captured = captureStructuredBody(body, response.status, schema);
  const searches = (body.output ?? []).filter((o) => o.type === "web_search_call").length;
  return { ...captured, usage: { ...captured.usage, ...(searches ? { webSearches: searches } : {}) }, sources: openAiWebSources(body) };
}

export async function retrieveStudioResponse(id: string, schema: z.ZodType, fetchImpl: typeof fetch = fetch) {
  if (!/^resp_[a-zA-Z0-9_-]+$/.test(id)) throw new Error("STUDIO-RESULT-CONTEXT");
  const key = getServerSecret("OPENAI_API_KEY");
  if (!key) throw new AiNotConfiguredError("OPENAI_API_KEY is not set");
  let response: Response;
  try {
    response = await fetchImpl(RESPONSES_ENDPOINT + "/" + id, { headers: { authorization: "Bearer " + key }, signal: AbortSignal.timeout(20000), cache: "no-store" });
  } catch { throw new ProviderError("OpenAI retrieval interrupted", "openai", null, true, "network"); }
  if (!response.ok) throw new ProviderError("OpenAI retrieval failed", "openai", response.status, response.status === 429 || response.status >= 500, "http");
  let body: OpenAiResponseBody;
  try { body = await response.json(); }
  catch { throw new ProviderError("OpenAI retrieval interrupted", "openai", null, true, "network"); }
  if (body.id !== id) throw new Error("STUDIO-RESULT-CONTEXT");
  if (body.status === "queued" || body.status === "in_progress") return { pending: body.status as "queued" | "in_progress" };
  return captureStructuredBody(body, response.status, schema);
}

function captureStructuredBody(body: OpenAiResponseBody, status: number, schema: z.ZodType): OpenAiStructuredResult<OpenAiCapturedResult> {
  const input = body.usage?.input_tokens, output = body.usage?.output_tokens, cached = body.usage?.input_tokens_details?.cached_tokens ?? 0;
  if (![input, output, cached].every(value => typeof value === "number" && Number.isSafeInteger(value) && value >= 0) || cached > input!) throw new ProviderError("openai usage missing or invalid", "openai", status, false, "unknown_usage");
  const usage: Usage = { inputTokens: input! - cached, outputTokens: output!, cachedInputTokens: cached };
  const content = Array.isArray(body.output) ? body.output.flatMap(item => Array.isArray(item?.content) ? item.content : []).filter(item => !!item && typeof item === "object") : [];
  const text = typeof body.output_text === "string" ? body.output_text : content.filter(item => ["output_text", "text"].includes(item?.type)).map(item => typeof item.text === "string" ? item.text : "").join("");
  const fail = (code: OpenAiCapturedFailureCode, result: unknown, paths: string[] = []) => ({ data: { result, failure: { code, paths } }, usage });
  if (body.status === "incomplete") return fail("STUDIO-AI-INCOMPLETE", text);
  if (content.some(item => item.type === "refusal")) return fail("STUDIO-AI-REFUSAL", null);
  if (body.status !== "completed") return fail("STUDIO-AI-RESPONSE-STATE", text);
  if (!text) return fail("STUDIO-AI-NO-OUTPUT", null);
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return fail("STUDIO-AI-JSON", text); }
  const validated = parseStructuredOutput(schema, parsed);
  if (!validated.success) return fail("STUDIO-AI-OUTPUT-SCHEMA", parsed, structuredIssuePaths(validated.error));
  return { data: { result: validated.data }, usage };
}

export async function openaiStructured<S extends z.ZodType>(req: OpenAiStructuredRequest<S>, fetchImpl: typeof fetch = fetch): Promise<OpenAiStructuredResult<z.infer<S>>> {
  const { body, status } = await requestOpenAiStructured(req, fetchImpl);
  if (body.status === "incomplete") {
    throw new ProviderError("openai response incomplete (max_output_tokens?)", "openai", status, true);
  }
  const text =
    body.output_text ??
    body.output?.flatMap((o) => o.content ?? []).find((c) => c.type === "output_text" || c.type === "text")?.text ??
    null;
  if (!text) throw new ProviderError("openai response had no text output", "openai", status, true);

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ProviderError("openai structured output was not valid JSON", "openai", status, true);
  }
  const validated = req.schema.safeParse(parsed);
  if (!validated.success) {
    throw new ProviderError(`openai structured output did not match the schema: ${validated.error.issues[0]?.message ?? "invalid"}`, "openai", status, true);
  }
  const searches = (body.output ?? []).filter((o) => o.type === "web_search_call").length;
  return {
    data: validated.data as z.infer<S>,
    usage: {
      inputTokens: body.usage?.input_tokens ?? 0,
      outputTokens: body.usage?.output_tokens ?? 0,
      cachedInputTokens: body.usage?.input_tokens_details?.cached_tokens ?? 0,
      ...(searches ? { webSearches: searches } : {}),
      ...(body.service_tier === "flex" ? { halfPrice: true } : {}),
    },
    ...(req.params.web_search ? { sources: openAiWebSources(body) } : {}),
    ...(req.params.web_search && body.output?.some(item => item.action?.type === "open_page") ? {
      openedPages: body.output.flatMap(item => item.type === "web_search_call" && item.status === "completed" &&
        item.action?.type === "open_page" && item.action.url ? [item.action.url] : []),
    } : {}),
  };
}

/** D-175: every page the web search returned, opened or the answer cited, once each (http/https only). */
export function openAiWebSources(body: OpenAiResponseBody): WebSource[] {
  const found = new Map<string, WebSource>();
  const add = (url?: string, title?: string) => {
    if (!url || !/^https?:\/\//i.test(url)) return;
    const clean = stripOpenAiTracking(url);
    const known = found.get(clean);
    if (!known || (!known.title && title)) found.set(clean, { url: clean, title: (title ?? "").trim().slice(0, 200) });
  };
  for (const item of body.output ?? []) {
    for (const src of item.action?.sources ?? []) add(src.url, src.title);
    // A completed open_page identifies its own URL even when search results listed only a landing page.
    if (item.type === "web_search_call" && item.status === "completed" && item.action?.type === "open_page") {
      add(item.action.url ?? undefined);
    }
    for (const part of item.content ?? []) for (const a of part.annotations ?? []) if (a.type === "url_citation") add(a.url, a.title);
  }
  return [...found.values()];
}

/**
 * 2026-12-09: OpenAI answers HTTP 429 both for "too many requests" (wait a minute) and for
 * "no money left" (insufficient_quota / billing limit) — the second never heals by itself.
 */
export async function openaiFailure(res: Response): Promise<{ code: string; quota: boolean }> {
  let code = "", all = "";
  try {
    const body = await res.json() as { error?: { code?: unknown; type?: unknown; message?: unknown } };
    const { code: own, type, message } = body?.error ?? {};
    // Only the short technical name is kept in the log; the sentence is read but never stored.
    code = String(own ?? type ?? "").replace(/[^\w.-]/g, "").slice(0, 60);
    all = [own, type, message].filter(part => typeof part === "string").join(" ");
  } catch { /* status alone */ }
  // 2027-01-01: every call answered 429 under a name this list did not know, and the role moved to another company.
  return { code, quota: /insufficient_quota|billing_hard_limit|billing_not_active|quota_exceeded|credit_balance|exceeded your current quota|billing (?:hard )?limit|(?:monthly|usage|spend(?:ing)?) (?:budget|limit)|out of credits|credit balance/i.test(all) };
}

/**
 * Speech to text. `gpt-transcribe` (D-252, replaces whisper-1) answers in plain `json` with the billed
 * duration in `usage`, and takes `languages[]` instead of `language`.
 */
export async function openaiTranscribe(req: { model: string; audio: File; params: RouteParams }, fetchImpl: typeof fetch = fetch): Promise<{ data: string; usage: Usage }> {
  const key = getServerSecret("OPENAI_API_KEY");
  if (!key) throw new AiNotConfiguredError("OPENAI_API_KEY is not set");
  const form = new FormData();
  form.set("file", req.audio);
  form.set("model", req.model);
  form.set("response_format", "json");
  form.append("languages[]", "uk");
  let res: Response;
  try {
    res = await fetchImpl("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers: { authorization: `Bearer ${key}` }, body: form,
      signal: AbortSignal.timeout(req.params.timeout_ms ?? 30_000),
    });
  } catch { throw new ProviderError("openai transcription network error", "openai", null, true); }
  if (!res.ok) {
    const failure = await openaiFailure(res);
    if (failure.quota) throw new ProviderError(`openai transcription error ${res.status}: ${failure.code}`, "openai", res.status, false, "quota");
    throw new ProviderError(`openai transcription error ${res.status}`, "openai", res.status, res.status === 429 || res.status >= 500);
  }
  const parsed = z.object({
    text: z.string(),
    usage: z.object({ type: z.literal("duration"), seconds: z.number().finite().nonnegative() }),
  }).parse(await res.json());
  // Never put provider output or audio into logs. The router records the real billed duration.
  return { data: parsed.text.trim(), usage: { inputTokens: Math.ceil(parsed.usage.seconds), outputTokens: 0 } };
}

