import "server-only";
import { transcribeAudio } from "@/server/ai/router";
import { ensureLessonVoiceConfig } from "@/server/voice/config";
import { requestNarration, type NarrationAudio } from "@/server/lessons/narration";
import { checkVoice, type VoiceCheck } from "@/lib/voice-check";

/** Recordings tried per slide before the best one is kept: a whole lesson pays for one more take at most. */
export const VOICE_ATTEMPTS = 3, LESSON_VOICE_ATTEMPTS = 2;

/**
 * Alex 2026-12-07: the «Від автора» video had voice errors and long silences. Each slide's
 * recording is heard back (Whisper, ~$0.001 a slide) and compared with its text; a bad take is
 * recorded again, up to three takes, and the best one is kept with its remarks. If the listener
 * itself fails, the take is kept unchecked (the voice is never blocked by the check). D-265: every lesson
 * is heard back, not only the news.
 */
export async function voiceCheckedNarration(
  family: string, ref: { table: string; id: string }, written: string, spoken: string,
  options: { openaiOnly?: boolean; voiceId?: string }, attempts = VOICE_ATTEMPTS, language?: string,
): Promise<{ audio: NarrationAudio; check: VoiceCheck | null }> {
  let best: { audio: NarrationAudio; check: VoiceCheck | null } | null = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const audio = await requestNarration(family, ref, spoken, language, options);
    if (!audio) break;
    const check = await hear(family, ref, audio, written, spoken);
    if (!check || check.ok) return { audio, check };
    if (!best || score(check) > score(best.check!)) best = { audio, check };
  }
  if (!best) throw new Error("Не вдалося озвучити слайд. Перевір голосовий сервіс і бюджет.");
  return best;
}

const score = (c: VoiceCheck) => c.words - Math.max(0, c.seconds - c.expected) / Math.max(1, c.expected);

async function hear(family: string, ref: { table: string; id: string }, audio: NarrationAudio, written: string, spoken: string) {
  try {
    await ensureLessonVoiceConfig(family);
    const bytes = Buffer.from(audio.audioBase64, "base64");
    const type = audio.mimeType || "audio/mpeg";
    const file = new File([bytes], type.includes("wav") ? "slide.wav" : "slide.mp3", { type });
    const heard = await transcribeAudio(file, { familyId: family, ref });
    // The voice reads numbers and formulas as words, the listener writes them either way: the closer text counts.
    const [a, b] = [checkVoice(written, heard.result, heard.audioSeconds), checkVoice(spoken, heard.result, heard.audioSeconds)];
    return b.ok || (!a.ok && b.words > a.words) ? b : a;
  } catch (error) {
    console.warn(`voice check skipped: ${(error as Error).message.slice(0, 120)}`);
    return null;
  }
}
