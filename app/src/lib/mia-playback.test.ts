import { it, expect } from "vitest";
import { voicePlayback } from "./mia-playback";
import { VoiceLimitError, VoiceOffError, receiveVoice } from "./mia-stream";

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const first = "Початок.";
const answer = { reply: first + " Далі.", rest: "Далі." };

it("stops the network timer before lengthy playback completes", async () => {
  const control = new AbortController();
  let timedOut = false;
  const result = await voicePlayback(control.signal, async (signal, emit) => {
    signal.addEventListener("abort", () => { timedOut = true; });
    emit(first);
    return answer;
  }, async (_, start) => { start(); await wait(30); return true; }, () => {}, 5);
  expect(timedOut).toBe(false);
  expect(result).toEqual(answer);
});

it("saves the interrupted opening once even when the last packet is late", async () => {
  const control = new AbortController();
  const saved: string[] = [];
  const result = voicePlayback(control.signal, async (_, emit) => {
    emit(first);
    await wait(5);
    return answer;
  }, async (_, start) => { start(); return true; }, value => saved.push(value));
  control.abort();
  control.abort();
  expect(await result.catch(() => "stopped")).toBe("stopped");
  expect(saved).toEqual([first]);
});

it("finishes speaking the first sentence before indicating an interrupted stream", async () => {
  let finished = false;
  const result = await voicePlayback(new AbortController().signal, async (_, emit) => {
    emit(first);
    throw new Error("broken stream");
  }, async (_, start) => { start(); await wait(5); finished = true; return true; }, () => {});
  expect(finished).toBe(true);
  expect(result.reply).toContain(first);
  expect(result.rest).toBe("Далі зв’язок обірвався. Продовжимо?");
});

it("tells a spent limit from a lost connection", async () => {
  for (const response of [new Response(null, { status: 402 }), new Response('{"limit":true}\n', { headers: { "content-type": "application/x-ndjson" } })]) {
    await expect(voicePlayback(new AbortController().signal, (_, emit) => receiveVoice(response, emit), async () => true, () => {})).rejects.toBeInstanceOf(VoiceLimitError);
  }
});

it("falls back to the free replies when the live talk is switched off", async () => {
  await expect(receiveVoice(new Response(null, { status: 404 }), () => {})).rejects.toBeInstanceOf(VoiceOffError);
});
