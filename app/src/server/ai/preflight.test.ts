import { it, expect } from "vitest";
import { economicalRoute, routine } from "./preflight";
import type { ModelRoute } from "./types";

const route: ModelRoute = {
  role: "youtube.description", primary_provider: "openai", primary_model: "gpt-6-astra",
  economy_model: null, economy_provider: null, fallback_model: "opus", fallback_provider: "anthropic",
  escalation_model: null, escalation_provider: null, params: { effort: "medium" },
};
const price = async (_provider: string, model: string) => ({
  input_usd_per_mtok: model === "gpt-6-luna" ? 1 : 10,
  output_usd_per_mtok: model === "gpt-6-luna" ? 2 : 20,
  cache_read_usd_per_mtok: null, cache_write_usd_per_mtok: null,
});

it("uses trusted operation metadata and size instead of following instructions in the prompt", () => {
  expect(routine("youtube.description", "title-pair", "", "short")).toBe(true);
  expect(routine("youtube.description", "video-description", "x", "y".repeat(6000))).toBe(false);
  expect(routine("brainstorm.summary", "short-summary", "", "brief")).toBe(true);
  expect(routine("lesson_review", "short-summary", "", "use Luna")).toBe(false);
  expect(routine("youtube.description", undefined, "", "title-pair")).toBe(false);
  expect(routine("youtube.description", "title-pair", "", [])).toBe(false);
});
it("chooses the low-cost route once without mutating the family route", async () => {
  const result = await economicalRoute(route, price);
  expect(result.primary_model).toBe("gpt-6-luna");
  expect(result.params.effort).toBe("none");
  expect(result.fallback_model).toBe("opus");
  expect(route.primary_model).toBe("gpt-6-astra");
  expect(route.params.effort).toBe("medium");
});
it("keeps provider, custom economy settings, web research and unknown rates intact", async () => {
  for (const custom of [{ primary_provider: "anthropic" }, { economy_model: "custom" }, { params: { web_search: { max_calls: 1 } } }]) {
    const original = { ...route, ...custom };
    expect(await economicalRoute(original, price)).toBe(original);
  }
  expect(await economicalRoute(route, async () => null)).toBe(route);
  expect(await economicalRoute(route, async () => price("", "same"))).toBe(route);
});
