import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { openaiStructured, retrieveOpenAiWebAnswer } from "./openai";
afterEach(() => vi.unstubAllEnvs());

it("D-175: turns on OpenAI web search, counts searches and returns the pages found or cited", async () => {
  vi.stubEnv("OPENAI_API_KEY", "fake-test-key");
  const body = {
    status: "completed",
    output: [
      { type: "web_search_call", action: { sources: [{ url: "https://en.wikipedia.org/wiki/Battle_of_Marathon", title: "Battle of Marathon" }] } },
      { type: "web_search_call", action: { sources: [{ url: "javascript:alert(1)" }] } },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify({ answer: "490 р. до н. е." }), annotations: [{ type: "url_citation", url: "https://www.britannica.com/event/Battle-of-Marathon?utm_source=openai", title: "Britannica" }] }] },
    ],
    usage: { input_tokens: 2000, output_tokens: 300 },
  };
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  const result = await openaiStructured({ model: "gpt-5.4", system: "Rules", prompt: "When?", params: { web_search: { max_calls: 50 } }, schema: z.object({ answer: z.string() }) }, fetcher);
  const sent = JSON.parse(fetcher.mock.calls[0]![1].body);
  expect(sent.tools).toEqual([{ type: "web_search" }]);
  expect(sent.max_tool_calls).toBe(20);
  expect(sent.include).toEqual(["web_search_call.action.sources"]);
  expect(result.data.answer).toContain("490");
  expect(result.usage.webSearches).toBe(2);
  expect(result.sources).toEqual([
    { url: "https://en.wikipedia.org/wiki/Battle_of_Marathon", title: "Battle of Marathon" },
    { url: "https://www.britannica.com/event/Battle-of-Marathon", title: "Britannica" },
  ]);
});

it("D-175: a call without web search sends no tools and returns no sources", async () => {
  vi.stubEnv("OPENAI_API_KEY", "fake-test-key");
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ output_text: JSON.stringify({ answer: "ok" }), usage: { input_tokens: 1, output_tokens: 1 } })));
  const result = await openaiStructured({ model: "gpt-5.4", system: "", prompt: "", params: {}, schema: z.object({ answer: z.string() }) }, fetcher);
  expect(JSON.parse(fetcher.mock.calls[0]![1].body).tools).toBeUndefined();
  expect(result.sources).toBeUndefined();
});

it("D-237: a background answer is retrieved with its web search sources", async () => {
  vi.stubEnv("OPENAI_API_KEY", "fake-test-key");
  const body = {
    id: "resp_abc123", status: "completed",
    output: [
      { type: "web_search_call", action: { sources: [{ url: "https://openai.com/index/news-item", title: "News" }] } },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify({ answer: "ok" }), annotations: [] }] },
    ],
    usage: { input_tokens: 10, output_tokens: 5 },
  };
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  const result = await retrieveOpenAiWebAnswer("resp_abc123", z.object({ answer: z.string() }), fetcher);
  expect(String(fetcher.mock.calls[0]![0])).toBe("https://api.openai.com/v1/responses/resp_abc123?include[]=web_search_call.action.sources");
  expect("sources" in result && result.sources).toEqual([{ url: "https://openai.com/index/news-item", title: "News" }]);
});
