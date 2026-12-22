import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { geminiTts, readPcm } from "./gemini-tts";
import { TUTOR_VOICE } from "@/lib/tutor-voice";

beforeEach(() => { vi.stubEnv("GEMINI_API_KEY", "test-key-not-real"); });
afterEach(() => { vi.unstubAllEnvs(); });

function tone(seconds: number) {
  const pcm = Buffer.alloc(24_000 * seconds * 2);
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), i * 2);
  return pcm;
}
function wav(pcm: Buffer) {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + pcm.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(24_000, 24); head.writeUInt32LE(48_000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write("data", 36); head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}
const answer = (mimeType: string, data: Buffer, finishReason = "STOP") => new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ inlineData: { mimeType, data: data.toString("base64") } }] } }] }));
const ask = (res: Response, voiceId?: string) => { const f = vi.fn().mockResolvedValue(res); return { f, result: geminiTts({ model: "gemini-3.8-flash-tts", text: "Привіт", voiceId, params: {} }, f) }; };

it("turns Gemini's WAV or raw PCM into MP3 of the same length", async () => {
  for (const [type, data] of [["audio/wav", wav(tone(2))], ["audio/L16;codec=pcm;rate=24000", tone(2)]] as const) {
    const { f, result } = ask(answer(type, data), TUTOR_VOICE.m);
    const { data: audio } = await result;
    expect(audio.mimeType).toBe("audio/mpeg");
    const mp3 = Buffer.from(audio.audioBase64, "base64");
    expect(mp3[0]).toBe(0xff); // MPEG frame sync
    expect(mp3.length / (96_000 / 8)).toBeCloseTo(2, 0);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toContain("/models/gemini-3.8-flash-tts:generateContent");
    expect(JSON.parse(init.body).generationConfig).toEqual({ responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Charon" } } } });
  }
});

it("does not save silent failures or cut-off speech, and tells empty funds apart", async () => {
  await expect(ask(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Привіт" }] } }] }))).result).rejects.toMatchObject({ provider: "gemini", retryable: true });
  await expect(ask(answer("audio/wav", wav(tone(1)), "MAX_TOKENS")).result).rejects.toMatchObject({ retryable: false });
  await expect(ask(new Response("{}", { status: 402 })).result).rejects.toMatchObject({ code: "quota" });
  await expect(ask(new Response("private", { status: 503 })).result).rejects.toMatchObject({ retryable: true, message: "gemini tts error 503" });
  expect(() => readPcm(Buffer.from("OggS1234"), "audio/ogg")).toThrow("unexpected audio type");
});
