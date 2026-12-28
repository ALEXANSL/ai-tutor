import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const stubs = vi.hoisted(() => ({
  auth: vi.fn(), names: vi.fn(), call: vi.fn(), load: vi.fn(), provider: vi.fn(), limit: vi.fn(),
  Blocked: class extends Error {},
}));
vi.mock("@/server/auth/session", () => ({ getSessionContext: stubs.auth }));
vi.mock("@/server/brainstorm/backlog", () => ({ privateWords: stubs.names }));
vi.mock("@/server/jarvis/voice-limit", () => ({ voiceLimitReached: stubs.limit }));
vi.mock("@/server/ai/types", () => ({ BudgetBlockedError: stubs.Blocked }));
vi.mock("@/server/ai/router", () => ({
  callStructured: stubs.call, defaultRouterDeps: { loadRoute: stubs.load, providers: { structured: { openai: stubs.provider } } },
}));

const origin = "https://demo.example";
function request(from = origin, consent = true, accept = "application/json") {
  return POST(new Request(origin + "/api/parent/mia", {
    method: "POST", headers: { accept, origin: from, "content-type": "application/json" },
    body: JSON.stringify({ consent, question: "Як допомогти Олі?",
      memory: [{ question: "Де Оля?", answer: "Говоримо з Олею." }] }),
  }));
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MIA_VOICE_AI", "");
  vi.stubEnv("MIA_WEB_MAX_CALL_USD", "0.08");
  stubs.limit.mockResolvedValue(false);
  stubs.auth.mockResolvedValue({ kind: "user", role: "parent", familyId: "demo" });
  stubs.names.mockResolvedValue(["Оля"]);
  stubs.call.mockResolvedValue({ result: { answerUk: "Почнімо." } });
});
afterEach(() => { vi.unstubAllEnvs(); });

it("requires the feature, same origin, explicit consent and a parent", async () => {
  vi.stubEnv("MIA_VOICE_AI", "disabled");
  expect((await request()).status).toBe(404);
  vi.stubEnv("MIA_VOICE_AI", "");
  expect((await request("https://other.example")).status).toBe(403);
  expect((await request(origin, false)).status).toBe(400);
  for (const parentMode of ["none", "expired"]) {
    stubs.auth.mockResolvedValue({ kind: "user", role: "child", parentMode });
    expect((await request()).status).toBe(403);
  }
  expect(stubs.call).not.toHaveBeenCalled();
  expect(stubs.names).not.toHaveBeenCalled();
});
it("redacts the new question and both sides of memory, with separate accounting", async () => {
  expect((await request()).status).toBe(200);
  expect(stubs.names).toHaveBeenCalledWith("demo");
  const [role, data, ctx, deps] = stubs.call.mock.calls[0]!;
  expect(role).toBe("mia_voice");
  expect(ctx.familyId).toBe("demo");
  expect(JSON.parse(data.prompt)).toEqual({ question: "Як допомогти дитина?",
    memory: [{ question: "Де дитина?", answer: "Говоримо з дитина." }] });
  stubs.load.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: "friend_chat", params: { web_search: { max_calls: 1 }, budget_policy: "defer" } });
  expect(await deps.loadRoute("demo", role)).toEqual({ role, params: { budget_policy: "defer" },
    primary_provider: "openai", primary_model: "gpt-5.4", fallback_provider: "anthropic", fallback_model: "claude-sonnet-5",
    economy_provider: "openai", economy_model: "gpt-5.4-mini" });
});
it("fails closed on privacy lookup error and does not retry budget rejection", async () => {
  stubs.names.mockRejectedValueOnce(new Error("missing profile"));
  expect((await request()).status).toBe(503);
  expect(stubs.call).not.toHaveBeenCalled();
  stubs.call.mockRejectedValueOnce(new Error("budget blocked"));
  expect((await request()).status).toBe(503);
  expect(stubs.call).toHaveBeenCalledTimes(1);
});

it("streams a single opening then the validated reply through the configured provider", async () => {
  stubs.provider.mockImplementation(async ({ onDelta }) => {
    onDelta('{"answerUk":"Привіт!",');
    return { data: { answerUk: "Привіт!", moreUk: "Як день?" } };
  });
  stubs.call.mockImplementation(async (_role, _data, _ctx, deps) => ({
    result: (await deps.providers.structured.openai({})).data,
  }));
  const response = await request(origin, true, "application/x-ndjson");
  expect((await response.text()).trim().split("\n").map(line => JSON.parse(line))).toEqual([
    { first: "Привіт!" }, { reply: "Привіт! Як день?" },
  ]);
  expect(stubs.provider).toHaveBeenCalledTimes(1);
});

it("answers the parent in PIN mode on the shared device", async () => {
  stubs.auth.mockResolvedValue({ kind: "user", role: "child", parentMode: "active", familyId: "demo" });
  expect((await request()).status).toBe(200);
});
it("calls no model once the month's money is spent, and tells a budget stop from a failure", async () => {
  stubs.limit.mockResolvedValueOnce(true);
  expect((await request()).status).toBe(402);
  expect(stubs.call).not.toHaveBeenCalled();
  stubs.call.mockRejectedValue(new stubs.Blocked("budget"));
  expect((await request()).status).toBe(402);
  expect(JSON.parse(await (await request(origin, true, "application/x-ndjson")).text())).toEqual({ limit: true });
});

function web(question = "Яка погода в Києві?", memory: unknown[] = [], webConsent: true | null = true) {
  return POST(new Request(origin + "/api/parent/mia", {
    method: "POST", headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ consent: true, web: true, webConsent: webConsent ?? undefined, question, memory }),
  }));
}

it("keeps public search off by default and enforces role, privacy and monthly budget", async () => {
  vi.stubEnv("MIA_PUBLIC_WEB", "");
  expect((await web()).status).toBe(404);
  expect((await web("Погода", [], null)).status).toBe(403);
  vi.stubEnv("MIA_PUBLIC_WEB", "enabled");
  expect((await web("Пошук", [{ question: "Приватне", answer: "Так" }])).status).toBe(400);
  expect((await (await web("Знайди Олю в інтернеті")).json()).sources).toEqual([]);
  stubs.limit.mockResolvedValueOnce(true);
  expect((await web()).status).toBe(402);
  stubs.auth.mockResolvedValueOnce({ kind: "user", role: "child" });
  expect((await web()).status).toBe(403);
  expect(stubs.call).not.toHaveBeenCalled();
});

it("uses one budgeted lookup without memory or fallback and requires evidence", async () => {
  vi.stubEnv("MIA_PUBLIC_WEB", "enabled");
  const url = "https://example.org/weather";
  const result = { text: "Демо прогноз", urls: [url] };
  stubs.call.mockResolvedValueOnce({ result, sources: [{ url }] }).mockResolvedValueOnce({ result });
  const response = await web();
  expect(await response.json()).toMatchObject({ reply: result.text, sources: [url] });
  const [role, data, ctx, deps] = stubs.call.mock.calls[0]!;
  expect(role).toBe("mia_voice");
  expect(JSON.parse(data.prompt)).not.toHaveProperty("memory");
  stubs.load.mockResolvedValueOnce({ role, params: {}, primary_provider: "openai" });
  expect(await deps.loadRoute(ctx.familyId, role)).toMatchObject({
    fallback_provider: null, params: { web_search: { max_calls: 1 } },
  });
  expect((await (await web()).json()).sources).toEqual([]);
  expect(stubs.call).toHaveBeenCalledTimes(2);
});
