import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
vi.mock("server-only", () => ({}));
import { estimateCostUsd } from "../policy";
import { openaiStructured } from "./openai";

const answer = (tier: string) => Response.json({ status: "completed", service_tier: tier, output_text: '{"a":"x"}', usage: { input_tokens: 1000, output_tokens: 100 } });
const ask = (fetcher: typeof fetch, params = {}) => openaiStructured({ model: "gpt-5.4", system: "", prompt: "?", params: { service_tier: "flex", timeout_ms: 100_000, ...params }, schema: z.object({ a: z.string() }) }, fetcher);
const tiers = (fetcher: ReturnType<typeof vi.fn>) => fetcher.mock.calls.map(c => JSON.parse((c[1] as RequestInit).body as string).service_tier);
beforeEach(() => { vi.stubEnv("OPENAI_API_KEY", "test"); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("asks for the flex tier and halves only the token price", async () => {
  const fetcher = vi.fn().mockResolvedValue(answer("flex"));
  const { usage } = await ask(fetcher);
  expect(tiers(fetcher)).toEqual(["flex"]);
  expect(usage.halfPrice).toBe(true);
  const price = { input_usd_per_mtok: 2.5, output_usd_per_mtok: 15, cache_read_usd_per_mtok: 0.25, cache_write_usd_per_mtok: null };
  expect(estimateCostUsd(price, { ...usage, webSearches: 1 })).toBeCloseTo(0.002 + 0.01);
});

it("uses the standard tier, at its full price, when flex is busy", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ error: { code: "resource_unavailable" } }, { status: 429 })).mockResolvedValueOnce(answer("default"));
  const { usage } = await ask(fetcher);
  expect(tiers(fetcher)).toEqual(["flex", undefined]);
  expect(usage.halfPrice).toBeUndefined();
});

it("does not repeat a call without money or one that timed out", async () => {
  for (const error of [{ code: null, type: "x", message: "You exceeded your current quota, please check your plan." }, { code: "project_limit", message: "This project reached its monthly budget." }])
    await expect(ask(vi.fn().mockResolvedValue(Response.json({ error }, { status: 429 })))).rejects.toMatchObject({ code: "quota" });
  await expect(ask(vi.fn().mockImplementation(async () => Response.json({ error: { code: "rate_limit_exceeded", message: "Rate limit reached for gpt-5.4 on tokens per min (TPM): Limit 30000" } }, { status: 429 })))).rejects.toMatchObject({ code: "http" });
  const broke = vi.fn().mockResolvedValue(Response.json({ error: { code: "insufficient_quota" } }, { status: 429 }));
  await expect(ask(broke)).rejects.toMatchObject({ code: "quota" });
  expect(broke).toHaveBeenCalledOnce();
  const slow = vi.fn().mockRejectedValue(Object.assign(new Error("t"), { name: "TimeoutError" }));
  await expect(ask(slow)).rejects.toMatchObject({ code: "timeout" });
  expect(slow).toHaveBeenCalledOnce();
});
