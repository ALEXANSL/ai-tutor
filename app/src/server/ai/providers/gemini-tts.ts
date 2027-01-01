import "server-only";
import { Mp3Encoder } from "@breezystack/lamejs";
import { TUTOR_VOICE } from "@/lib/tutor-voice";
import { getServerSecret } from "@/server/env";
import { AiNotConfiguredError, ProviderError, requestTimedOut, type AudioResult, type RouteParams, type Usage } from "../types";

/**
 * Gemini text-to-speech (D-252): the reserve voice after OpenAI closes its Speech API, and the
 * audiobook voice. Gemini answers with WAV or raw PCM only, while storage, the player and the video
 * builder expect MP3, so the sound is encoded here.
 */
const MALE = "Charon", FEMALE = "Kore";
/** A long slide takes Gemini much longer than ElevenLabs; the old 30 s route limits would cut it off. */
const MIN_TIMEOUT_MS = 90_000;

function geminiVoice(requested?: string) {
  return requested === "onyx" || requested === TUTOR_VOICE.m ? MALE : FEMALE;
}

export async function geminiTts(req: { model: string; text: string; voiceId?: string; params: RouteParams }, fetchImpl: typeof fetch = fetch): Promise<{ data: AudioResult; usage: Usage }> {
  const key = getServerSecret("GOOGLE_GENERATIVE_AI_API_KEY") ?? getServerSecret("GEMINI_API_KEY") ?? getServerSecret("GOOGLE_API_KEY");
  if (!key) throw new AiNotConfiguredError("Gemini API key missing");
  if (!req.text.trim()) throw new ProviderError("gemini tts: empty text", "gemini", null, false);
  let res: Response;
  try {
    res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: req.text }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: geminiVoice(req.voiceId) } } } },
      }),
      signal: AbortSignal.timeout(Math.max(req.params.timeout_ms ?? 0, MIN_TIMEOUT_MS)),
    });
  } catch (e) {
    if (requestTimedOut(e)) throw new ProviderError("gemini tts timed out", "gemini", null, true, "timeout");
    throw new ProviderError(`gemini tts network error: ${(e as Error).name}`, "gemini", null, true);
  }
  if (!res.ok) {
    if (res.status === 402) throw new ProviderError("gemini tts error 402", "gemini", 402, false, "quota");
    throw new ProviderError(`gemini tts error ${res.status}`, "gemini", res.status, res.status === 429 || res.status >= 500);
  }
  const body = await res.json().catch(error => {
    if (requestTimedOut(error)) throw new ProviderError("gemini tts body timed out", "gemini", null, true, "timeout");
    throw error;
  }) as { candidates?: { finishReason?: string; content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[] };
  const candidate = body.candidates?.[0];
  const parts = (candidate?.content?.parts ?? []).flatMap(p => (p.inlineData?.data ? [p.inlineData] : []));
  if (!parts.length) throw new ProviderError("gemini tts: no audio in the answer", "gemini", res.status, true);
  // Speech cut off by the output limit must not be saved as a whole slide.
  if (candidate?.finishReason && candidate.finishReason !== "STOP") throw new ProviderError(`gemini tts stopped: ${candidate.finishReason}`, "gemini", res.status, false);
  const sound = parts.map(p => readPcm(Buffer.from(p.data!, "base64"), p.mimeType ?? ""));
  const mp3 = encodeMp3(Buffer.concat(sound.map(s => s.pcm)), sound[0]!.rate);
  return { data: { audioBase64: mp3.toString("base64"), mimeType: "audio/mpeg" }, usage: { inputTokens: 0, outputTokens: 0 } };
}

/** 16-bit mono samples from a WAV file or from raw PCM ("audio/L16;codec=pcm;rate=24000"). */
export function readPcm(bytes: Buffer, mimeType: string): { pcm: Buffer; rate: number } {
  if (bytes.toString("latin1", 0, 4) !== "RIFF") {
    if (!/l16|pcm/i.test(mimeType)) throw new ProviderError(`gemini tts: unexpected audio type ${mimeType.slice(0, 40)}`, "gemini", 200, false);
    return { pcm: bytes, rate: Number(/rate=(\d+)/.exec(mimeType)?.[1]) || 24_000 };
  }
  let rate = 24_000;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = bytes.toString("latin1", at, at + 4), size = bytes.readUInt32LE(at + 4), start = at + 8;
    if (id === "fmt ") {
      if (bytes.readUInt16LE(start + 2) !== 1 || bytes.readUInt16LE(start + 14) !== 16) throw new ProviderError("gemini tts: unexpected WAV format", "gemini", 200, false);
      rate = bytes.readUInt32LE(start + 4);
    }
    // A streamed WAV may declare a bigger size than it holds; subarray stops at the end.
    if (id === "data") return { pcm: bytes.subarray(start, start + size), rate };
    at = start + size + (size % 2);
  }
  throw new ProviderError("gemini tts: WAV without sound", "gemini", 200, true);
}

export function encodeMp3(pcm: Buffer, rate: number): Buffer {
  const samples = new Int16Array(pcm.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2);
  const encoder = new Mp3Encoder(1, rate, 96);
  const out: Buffer[] = [];
  const keep = (chunk: Int8Array | Uint8Array) => { if (chunk.length) out.push(Buffer.from(chunk)); };
  for (let i = 0; i < samples.length; i += 1152) keep(encoder.encodeBuffer(samples.subarray(i, i + 1152)));
  keep(encoder.flush());
  return Buffer.concat(out);
}

