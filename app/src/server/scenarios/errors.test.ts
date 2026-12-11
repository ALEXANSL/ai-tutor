import { describe, expect, it, vi } from "vitest";
vi.mock("@/server/drive/google", () => ({ DriveError: class extends Error {} }));
import { ProviderError } from "@/server/ai/types";
import { scenarioErrorText } from "./errors";

describe("scenarioErrorText", () => {
  it("names OpenAI when its account is out of money", () => {
    const text = scenarioErrorText(new ProviderError("openai responses error 429: insufficient_quota", "openai", 429, false, "quota"));
    expect(text).toContain("Закінчились гроші");
    expect(text).toContain("OpenAI");
    expect(text).not.toContain("вчасно");
  });

  it("keeps OpenAI's empty account visible when the Claude reserve fails too", () => {
    const reserve = new ProviderError("anthropic request error 400: credit balance is too low", "anthropic", 400, false, "quota");
    Object.defineProperty(reserve, "primaryError", { value: new ProviderError("openai responses error 429: insufficient_quota", "openai", 429, false, "quota") });
    const text = scenarioErrorText(reserve);
    expect(text).toContain("OpenAI");
    expect(text).toContain("Anthropic");
  });

  it("says timeout only for a real timeout", () => {
    expect(scenarioErrorText(new ProviderError("openai request did not complete", "openai", null, true, "timeout"))).toContain("OpenAI не відповів вчасно");
    expect(scenarioErrorText(new ProviderError("openai responses error 500", "openai", 500, true, "http"))).toContain("код 500");
  });

  it("passes Ukrainian messages through", () => {
    expect(scenarioErrorText(new Error("Серію не знайдено."))).toBe("Серію не знайдено.");
  });
});
