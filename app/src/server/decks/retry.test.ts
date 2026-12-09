import { describe, expect, it } from "vitest";
import { AiNotConfiguredError, ProviderError } from "@/server/ai/types";
import { deckRetry } from "./retry";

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

  it("still sends a missing key to the access settings", () => {
    expect(deckRetry(new AiNotConfiguredError("OPENAI_API_KEY is not set"), 0)?.reason).toMatch(/налаштування доступу/);
  });
});
