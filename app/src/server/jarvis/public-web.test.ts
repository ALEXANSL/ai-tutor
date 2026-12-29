import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { searchPublicWeb } from "./public-web";
import type { RouterDeps } from "@/server/ai/router";

vi.mock("@/server/env", () => ({ getServerSecret: () => "test-only" }));
vi.mock("@/server/ai/router", () => ({
  async callStructured(_role: string, req: object, _ctx: object, deps: RouterDeps) {
    try {
      const res = await deps.providers.structured.openai!({
        ...(req as Parameters<RouterDeps["providers"]["structured"][string]>[0]),
        model: "mock", params: { web_search: { max_calls: 1 } },
      });
      return { result: res.data, sources: res.sources };
    } catch (error) {
      await deps.recordCall("demo", { status: "error", cost_usd: 0 } as Parameters<RouterDeps["recordCall"]>[1]);
      throw error;
    }
  },
}));
beforeEach(() => { vi.stubEnv("MIA_WEB_MAX_CALL_USD", "0.08"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("requires an actual completed page read, not a mention in search results", async () => {
  const page = "https://example.org/article";
  const request = { query: "Прочитай " + page, page };
  const deps = { loadPrice: async () => ({}), providers: {} } as unknown as RouterDeps;
  const signal = new AbortController().signal;
  for (const action of ["search", "open_page"]) {
    const body = { type: "response.completed", response: { status: "completed",
      output_text: JSON.stringify({ text: "Перевірено в демо", urls: [page] }),
      output: [{ type: "web_search_call", status: "completed", action: { type: action, url: page, sources: [{ url: page }] } }],
    } };
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response("data: " + JSON.stringify(body) + "\n\n"));
    vi.stubGlobal("fetch", fetcher);
    const answer = await searchPublicWeb(request, "demo", signal, deps);
    expect(answer.sources).toEqual(action === "open_page" ? [page] : []);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1].body))).toMatchObject({
      store: false, tools: [{ type: "web_search" }], max_tool_calls: 1,
    });
  }
});

it("reserves the configured ceiling only after dispatch and never retries", async () => {
  const recordCall = vi.fn();
  const deps = { loadPrice: async () => ({}), recordCall, providers: {} } as unknown as RouterDeps;
  const fetcher = vi.fn().mockRejectedValue(new Error("network"));
  vi.stubGlobal("fetch", fetcher);
  const run = (signal: AbortSignal) => searchPublicWeb({ query: "Демо" }, "demo", signal, deps);
  await expect(run(AbortSignal.abort())).rejects.toThrow();
  expect(recordCall).toHaveBeenLastCalledWith("demo", expect.objectContaining({ cost_usd: 0 }));
  await expect(run(new AbortController().signal)).rejects.toThrow();
  expect(recordCall).toHaveBeenLastCalledWith("demo", expect.objectContaining({ cost_usd: 0.08 }));
  vi.stubEnv("MIA_WEB_MAX_CALL_USD", "");
  await expect(run(new AbortController().signal)).rejects.toThrow("ceiling");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("does not debit the estimated ceiling for explicit refusals, but still records uncertain failures", async () => {
  const recordCall = vi.fn();
  const deps = { loadPrice: async () => ({}), recordCall, providers: {} } as unknown as RouterDeps;
  for (const status of [401, 403, 429, 503]) {
    const fetcher = vi.fn(async () => new Response("{}", { status }));
    vi.stubGlobal("fetch", fetcher);
    await expect(searchPublicWeb({ query: "Демо" }, "demo", new AbortController().signal, deps)).rejects.toThrow();
    expect(recordCall).toHaveBeenLastCalledWith("demo", expect.objectContaining({ cost_usd: status === 503 ? 0.08 : 0 }));
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});
