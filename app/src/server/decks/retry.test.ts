import { describe, expect, it } from "vitest";
import { AiNotConfiguredError, ProviderError } from "@/server/ai/types";
import { deckRetry, NO_ANSWER, timedOut } from "./retry";

describe("deckRetry", () => {
  it("names the provider whose money ran out", () => {
    const policy = deckRetry(new ProviderError("openai tts error 429: insufficient_quota", "openai", 429, false, "quota"), 0);
    expect(policy?.seconds).toBe(3600);
    expect(policy?.reason).toMatch(/^OpenAI: закінчились кошти/);
    expect(deckRetry(new ProviderError("x", "elevenlabs", 401, false, "quota"), 0)?.reason).toMatch(/^ElevenLabs/);
  });

  it("keeps a plain rate limit as a short temporary wait", () => {
    expect(deckRetry(new ProviderError("openai tts error 429", "openai", 429, true), 0)?.reason).toBe("ШІ-сервіс тимчасово не завершив запит.");
  });

  it("asks a service that never answers in time ever more rarely: such calls may be charged (D-268)", () => {
    const slow = new ProviderError("timeout", "openai", null, true, "timeout");
    expect([0, 3, 6].map(failures => deckRetry(slow, failures, failures)?.seconds)).toEqual([30, 240, 21600]);
    expect(deckRetry(slow, 7, 0)?.stop).toBeUndefined(); // seven hours without money are not timeouts
    expect(deckRetry(slow, 7, 7)).toMatchObject({ stop: true, reason: NO_ANSWER });
  });

  it("counts a paid timeout hidden by a failed reserve, but not ordinary failures", () => {
    const reserve = new ProviderError("network", "gemini", null, true, "network");
    Object.defineProperty(reserve, "primaryError", { value: new ProviderError("timeout", "elevenlabs", null, true, "timeout") });
    expect(timedOut(reserve)).toBe(true);
    expect(deckRetry(reserve, 7, 7)).toMatchObject({ stop: true, reason: NO_ANSWER });

    const quota = new ProviderError("balance", "gemini", 402, false, "quota");
    Object.defineProperty(quota, "primaryError", { value: new ProviderError("network", "elevenlabs", null, true, "network") });
    expect(timedOut(quota)).toBe(false);
    expect(deckRetry(quota, 20, 7)?.seconds).toBe(3600);
    expect(timedOut(new DOMException("storage", "TimeoutError"))).toBe(false);
    expect(timedOut(new ProviderError("gateway timeout", "anthropic", 504, true))).toBe(true);
  });

  it("still sends a missing key to the access settings", () => {
    expect(deckRetry(new AiNotConfiguredError("OPENAI_API_KEY is not set"), 0)?.reason).toMatch(/налаштування доступу/);
  });
});

