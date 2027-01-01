import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { afterEach, describe, expect, it, vi } from "vitest";
import { geminiStudio } from "@/server/studio/gemini";
import { anthropicStructured } from "./anthropic";
import { elevenlabsTts } from "./elevenlabs";
import { geminiTts } from "./gemini-tts";

vi.mock("@/server/env", () => ({ getServerSecret: () => "fake-key" }));
afterEach(() => vi.unstubAllGlobals());

const structuredReq = { model: "test", system: "test", prompt: "test", schema: z.object({ answer: z.string() }), params: {} };
const audioReq = { model: "test", text: "test", params: {} };

describe("provider deadlines (D-268)", () => {
  it("preserves the SDK timeout instead of treating it as a generic network error", async () => {
    const client = {
      messages: { stream: () => ({ finalMessage: async () => { throw new Anthropic.APIConnectionTimeoutError(); } }) },
    } as unknown as Pick<Anthropic, "messages">;
    await expect(anthropicStructured(structuredReq, client)).rejects.toMatchObject({
      provider: "anthropic", code: "timeout", retryable: true,
    });
  });

  const adapters = [
    { name: "ElevenLabs speech", provider: "elevenlabs", call: (fake: typeof fetch) => elevenlabsTts(audioReq, fake) },
    { name: "Gemini speech", provider: "gemini", call: (fake: typeof fetch) => geminiTts(audioReq, fake) },
    { name: "Gemini structured", provider: "gemini", call: (fake: typeof fetch) => { vi.stubGlobal("fetch", fake); return geminiStudio(structuredReq); } },
  ];

  for (const { name, provider, call } of adapters) {
    it.each(["TimeoutError", "AbortError"])(
      `${name}: counts %s before the response headers`, async errorName => {
        const fake = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("deadline", errorName));
        await expect(call(fake)).rejects.toMatchObject({ provider, code: "timeout", retryable: true });
      },
    );
    it(`${name}: counts deadline during body read after headers`, async () => {
      const fail = async () => { throw new DOMException("deadline", "AbortError"); };
      const fake = vi.fn<typeof fetch>().mockResolvedValue({ ok: true, status: 200, json: fail, arrayBuffer: fail } as unknown as Response);
      await expect(call(fake)).rejects.toMatchObject({ provider, code: "timeout", retryable: true });
    });
    it(`${name}: does not count an ordinary failed connection as a deadline`, async () => {
      const fake = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"));
      await expect(call(fake)).rejects.not.toMatchObject({ code: "timeout" });
    });
  }
});
