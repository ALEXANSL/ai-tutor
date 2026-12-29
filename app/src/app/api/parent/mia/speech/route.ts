import { z } from "zod";
import { redactPublic } from "@/lib/brainstorm-materials";
import { ONLINE_VOICE_CHARS, VOICE_LIMIT_STATUS } from "@/lib/mia-stream";
import { TUTOR_VOICE } from "@/lib/tutor-voice";
import { ELEVENLABS_LOW_CHARS, elevenLabsCharactersLeft } from "@/server/ai/providers/elevenlabs";
import { callAudio, defaultRouterDeps, type RouterDeps } from "@/server/ai/router";
import { BudgetBlockedError, type ModelRoute } from "@/server/ai/types";
import { getSessionContext } from "@/server/auth/session";
import { privateWords } from "@/server/brainstorm/backlog";
import { voiceLimitReached } from "@/server/jarvis/voice-limit";

/** The fastest ElevenLabs model (about 0.3 s): half a credit a character, so half of the plan's price per character. */
const MODEL = "eleven_flash_v2_5";
const PRICE = { input_usd_per_mtok: 40, output_usd_per_mtok: 0, cache_read_usd_per_mtok: null, cache_write_usd_per_mtok: null };

const speechDeps: RouterDeps = {
  ...defaultRouterDeps,
  async loadRoute(_, role): Promise<ModelRoute> {
    return { role, primary_provider: "elevenlabs", primary_model: MODEL, fallback_provider: null, fallback_model: null,
      escalation_provider: null, escalation_model: null, economy_provider: null, economy_model: null,
      params: { timeout_ms: 12_000, budget_policy: "defer" } };
  },
  loadPrice: async () => PRICE,
};

const input = z.strictObject({ consent: z.literal(true), text: z.string().trim().min(1).max(ONLINE_VOICE_CHARS) });

/** Says one short line for a computer without a Ukrainian voice (Chrome on Windows). Same monthly limit as the live talk. */
export async function POST(req: Request) {
  if (process.env.MIA_VOICE_AI === "disabled") return new Response(null, { status: 404 });
  if (req.headers.get("origin") !== new URL(req.url).origin ||
      req.headers.get("content-type") !== "application/json") return new Response(null, { status: 403 });
  const user = await getSessionContext();
  if (user.kind !== "user" || (user.role !== "parent" && user.parentMode !== "active")) return new Response(null, { status: 403 });
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  try {
    const [names, limited, left] = await Promise.all([
      privateWords(user.familyId), voiceLimitReached(user.familyId), elevenLabsCharactersLeft(),
    ]);
    // The rest of the prepaid characters belongs to the lessons.
    if (limited || (left !== null && left < ELEVENLABS_LOW_CHARS)) return new Response(null, { status: VOICE_LIMIT_STATUS });
    const text = redactPublic(parsed.data.text, names).text.replaceAll("[приховано]", "").trim();
    if (!text) return new Response(null, { status: 400 });
    if (req.signal.aborted) return new Response(null, { status: 408 });
    const { result } = await callAudio("mia_voice", { text, voiceId: TUTOR_VOICE.f }, { familyId: user.familyId }, speechDeps);
    return new Response(Buffer.from(result.audioBase64, "base64"), {
      headers: { "Content-Type": result.mimeType, "Cache-Control": "private, no-store" },
    });
  } catch (error) { return new Response(null, { status: error instanceof BudgetBlockedError ? VOICE_LIMIT_STATUS : 503 }); }
}
