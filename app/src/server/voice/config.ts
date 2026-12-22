import "server-only";
import { GEMINI_TTS_MODEL, TRANSCRIBE_MODEL } from "@/server/ai/model-upgrades";
import { createServiceClient } from "@/server/supabase/clients";

/** Add routes as ordinary configuration rows, preserving parent overrides.
 * `voice_reply` names the reserve voice: ElevenLabs goes first in code (narrationDeps, D-251).
 * Existing tables already support arbitrary roles; no DDL or new credentials. */
export async function ensureLessonVoiceConfig(familyId: string) {
  const client = createServiceClient();
  const { error: priceError } = await client.from("model_prices").upsert({ provider: "openai", model: TRANSCRIBE_MODEL, input_usd_per_mtok: 75, output_usd_per_mtok: 0, notes: "$0.0045/min. input_tokens = rounded audio seconds; $75/1M seconds." }, { onConflict: "provider,model", ignoreDuplicates: true });
  if (priceError) { console.error("lesson_voice_setup: model price row unavailable"); throw new Error("voice_unavailable"); }
  const { error } = await client.from("model_routes").upsert([
    { family_id: familyId, role: "voice_transcription", primary_provider: "openai", primary_model: TRANSCRIBE_MODEL, params: { timeout_ms: 30_000, budget_policy: "defer" } },
    { family_id: familyId, role: "voice_reply", primary_provider: "gemini", primary_model: GEMINI_TTS_MODEL, params: { timeout_ms: 30_000, budget_policy: "defer" } },
  ], { onConflict: "family_id,role", ignoreDuplicates: true });
  if (error) { console.error("lesson_voice_setup: model route rows unavailable"); throw new Error("voice_unavailable"); }
}
