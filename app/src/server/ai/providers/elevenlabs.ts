import "server-only";
import type { ElevenLabsVoice } from "@/lib/elevenlabs-voice";
import { getServerSecret } from "@/server/env";
import { AiNotConfiguredError, ProviderError, requestTimedOut, type AudioResult, type RouteParams, type Usage } from "../types";

/**
 * ElevenLabs text-to-speech (ADR-049): the narration voice for narrated
 * presentations and every other passive narration once
 * `ELEVENLABS_API_KEY` is set. Only already-written lesson text is sent —
 * never the child's name or any personal data (CLAUDE.md, NFR-PRIV).
 */
const ENDPOINT = "https://api.elevenlabs.io/v1/text-to-speech/";

/** Premade multilingual voice used until the parent picks a Ukrainian one (ELEVENLABS_VOICE_ID). */
export const DEFAULT_ELEVENLABS_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb";
export const DEFAULT_ELEVENLABS_MODEL = "eleven_multilingual_v2";

/** ElevenLabs voice ids are 20 alphanumeric characters; OpenAI voice names ("alloy") are not. */
export function isElevenLabsVoiceId(value: string | undefined | null): value is string {
  return !!value && /^[A-Za-z0-9]{20}$/.test(value);
}

export function elevenLabsVoiceId(requested?: string): string {
  if (isElevenLabsVoiceId(requested)) return requested;
  const configured = getServerSecret("ELEVENLABS_VOICE_ID");
  return isElevenLabsVoiceId(configured) ? configured : DEFAULT_ELEVENLABS_VOICE_ID;
}

export interface ElevenLabsTtsRequest {
  model: string;
  text: string;
  voiceId?: string;
  params: RouteParams;
}

export async function elevenlabsTts(req: ElevenLabsTtsRequest, fetchImpl: typeof fetch = fetch): Promise<{ data: AudioResult; usage: Usage }> {
  const key = getServerSecret("ELEVENLABS_API_KEY");
  if (!key) throw new AiNotConfiguredError("ELEVENLABS_API_KEY is not set");
  if (!req.text.trim()) throw new ProviderError("elevenlabs tts: empty text", "elevenlabs", null, false);
  const voice = elevenLabsVoiceId(req.voiceId);
  let res: Response;
  try {
    res = await fetchImpl(`${ENDPOINT}${voice}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "audio/mpeg", "xi-api-key": key },
      body: JSON.stringify({
        text: req.text,
        model_id: req.model,
        // Calm, steady teacher voice. D-147: normal speed and a little more stability — a sped-up
        // multilingual voice swallowed endings and stumbled on Ukrainian words in the 2026-12-01 lessons.
        voice_settings: { stability: 0.55, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1.0 },
      }),
      signal: AbortSignal.timeout(req.params.timeout_ms ?? 60_000),
    });
  } catch (e) {
    if (requestTimedOut(e)) throw new ProviderError("elevenlabs tts timed out", "elevenlabs", null, true, "timeout");
    throw new ProviderError(`elevenlabs network error: ${(e as Error).name}`, "elevenlabs", null, true);
  }
  if (!res.ok) {
    // 401 = wrong key, 402/quota = subscription used up: both are worth falling back to OpenAI.
    const retryable = res.status === 429 || res.status >= 500;
    const reason = await errorReason(res);
    const quota = res.status === 402 || /quota_exceeded|credits|paid_plan_required/i.test(reason);
    throw new ProviderError(`elevenlabs tts error ${res.status}${reason ? `: ${reason}` : ""}`, "elevenlabs", res.status, quota ? false : retryable, quota ? "quota" : "http");
  }
  const bytes = Buffer.from(await res.arrayBuffer().catch(error => {
    if (requestTimedOut(error)) throw new ProviderError("elevenlabs tts body timed out", "elevenlabs", null, true, "timeout");
    throw error;
  }));
  if (!bytes.length) throw new ProviderError("elevenlabs tts: empty audio", "elevenlabs", res.status, true);
  return { data: { audioBase64: bytes.toString("base64"), mimeType: "audio/mpeg" }, usage: { inputTokens: 0, outputTokens: 0 } };
}

/** D-148: about one 15–20 minute narrated lesson in characters; below two lessons the parent is warned. */
export const ELEVENLABS_LESSON_CHARS = 19_000;
export const ELEVENLABS_LOW_CHARS = 2 * ELEVENLABS_LESSON_CHARS;

/**
 * D-148: voices in the account's "My Voices" (premade, added library voices and the parent's own
 * clones), read live from ElevenLabs — nothing is hard-coded. Own voices first, then Ukrainian.
 */
export async function listElevenLabsVoices(fetchImpl: typeof fetch = fetch): Promise<ElevenLabsVoice[]> {
  const key = getServerSecret("ELEVENLABS_API_KEY");
  if (!key) return [];
  try {
    const res = await fetchImpl("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return [];
    const body = await res.json() as { voices?: { voice_id?: unknown; name?: unknown; category?: unknown; labels?: Record<string, unknown>; description?: unknown; preview_url?: unknown; verified_languages?: { language?: unknown }[] }[] };
    const voices = (body.voices ?? []).flatMap(v => {
      if (!isElevenLabsVoiceId(String(v.voice_id))) return [];
      const language = String(v.labels?.language ?? v.verified_languages?.[0]?.language ?? "");
      return [{ id: String(v.voice_id), name: String(v.name ?? "").slice(0, 80), gender: String(v.labels?.gender ?? ""), language, description: String(v.description ?? v.labels?.descriptive ?? "").slice(0, 160), previewUrl: typeof v.preview_url === "string" && v.preview_url.startsWith("https://") ? v.preview_url : "", own: v.category === "cloned" || v.category === "generated" }];
    });
    return voices.sort((a, b) => Number(b.own) - Number(a.own) || Number(b.language === "uk") - Number(a.language === "uk") || a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** D-148: characters used and the monthly limit, or null when unknown. */
export async function elevenLabsQuota(fetchImpl: typeof fetch = fetch): Promise<{ used: number; limit: number; left: number; resetsAt: string | null } | null> {
  const key = getServerSecret("ELEVENLABS_API_KEY");
  if (!key) return null;
  try {
    const res = await fetchImpl("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const body = await res.json() as { character_count?: unknown; character_limit?: unknown; next_character_count_reset_unix?: unknown };
    const used = Number(body.character_count), limit = Number(body.character_limit), reset = Number(body.next_character_count_reset_unix);
    if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null;
    return { used, limit, left: Math.max(0, limit - used), resetsAt: Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toISOString() : null };
  } catch {
    return null;
  }
}

/**
 * D-148: characters left in this month's ElevenLabs subscription, or null when unknown (no key,
 * network error, unexpected answer). Reading it is free and does not spend characters.
 */
export async function elevenLabsCharactersLeft(fetchImpl: typeof fetch = fetch): Promise<number | null> {
  return (await elevenLabsQuota(fetchImpl))?.left ?? null;
}

/**
 * ElevenLabs explains a refusal in `detail` ({status, message} or a validation list):
 * e.g. "missing_permissions", "voice_not_found", "quota_exceeded". Kept short for the AI log;
 * the response never echoes the key.
 */
async function errorReason(res: Response): Promise<string> {
  try {
    const text = await res.text();
    let detail: unknown = text;
    try { detail = (JSON.parse(text) as { detail?: unknown }).detail ?? text; } catch { /* plain text */ }
    const reason = typeof detail === "string" ? detail
      : detail && typeof detail === "object" && "status" in detail
        ? [(detail as { status?: unknown }).status, (detail as { message?: unknown }).message].filter(Boolean).join(" — ")
        : JSON.stringify(detail);
    return reason.replace(/\s+/g, " ").trim().slice(0, 200);
  } catch {
    return "";
  }
}

