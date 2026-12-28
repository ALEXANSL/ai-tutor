import { afterEach, expect, it, vi } from "vitest";
import { searchPublicWeb } from "./public-web";
import type { RouterDeps } from "@/server/ai/router";

vi.mock("@/server/env", () => ({ getServerSecret: () => "test-only" }));
vi.mock("@/server/ai/router", () => ({
  async callStructured(_role: string, req: object, _ctx: object, deps: RouterDeps) {
    const res = await deps.providers.structured.openai!({
      ...(req as Parameters<RouterDeps["providers"]["structured"][string]>[0]),
      model: "mock", params: { web_search: { max_calls: 1 } },
    });
    return { result: res.data, sources: res.sources };
  },
}));
afterEach(() => vi.unstubAllGlobals());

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
