import "server-only";
import { createHash } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";
import { isElevenLabsVoiceId } from "@/server/ai/providers/elevenlabs";

/**
 * D-148: the family's default ElevenLabs narration voice. Stored as one key-value row in `jobs`
 * (like the catalog archive), so no SQL migration is needed. Without a row the voice from
 * ELEVENLABS_VOICE_ID is used.
 */
export const VOICE_SETTINGS_TYPE = "voice.settings";

function rowId(familyId: string) {
  const h = createHash("sha256").update(`${familyId}:${VOICE_SETTINGS_TYPE}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function defaultNarrationVoice(familyId: string): Promise<string | undefined> {
  const { data } = await forFamily(familyId).select("jobs", "voiceId:payload->>voiceId").eq("type", VOICE_SETTINGS_TYPE).eq("id", rowId(familyId)).maybeSingle<{ voiceId: string | null }>();
  return isElevenLabsVoiceId(data?.voiceId) ? data.voiceId : undefined;
}

export async function setDefaultNarrationVoice(familyId: string, voiceId: string) {
  if (!isElevenLabsVoiceId(voiceId)) throw new Error("Невідомий голос.");
  const { error } = await forFamily(familyId).upsert("jobs", [{ id: rowId(familyId), type: VOICE_SETTINGS_TYPE, status: "done", payload: { voiceId, savedAt: new Date().toISOString() } }], "id");
  if (error) throw new Error("Не вдалося зберегти голос. Спробуй ще раз.");
}
