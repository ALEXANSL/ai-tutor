import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const stubs = vi.hoisted(() => ({
  auth: vi.fn(), names: vi.fn(), call: vi.fn(), load: vi.fn(), provider: vi.fn(),
}));
vi.mock("@/server/auth/session", () => ({ getSessionContext: stubs.auth }));
vi.mock("@/server/brainstorm/backlog", () => ({ privateWords: stubs.names }));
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
  vi.stubEnv("MIA_VOICE_AI", "enabled");
  stubs.auth.mockResolvedValue({ kind: "user", role: "parent", familyId: "demo" });
  stubs.names.mockResolvedValue(["Оля"]);
  stubs.call.mockResolvedValue({ result: { answerUk: "Почнімо." } });
});
afterEach(() => { vi.unstubAllEnvs(); });

it("requires the feature, same origin, explicit consent and a parent account", async () => {
  vi.stubEnv("MIA_VOICE_AI", "");
  expect((await request()).status).toBe(404);
  vi.stubEnv("MIA_VOICE_AI", "enabled");
  expect((await request("https://other.example")).status).toBe(403);
  expect((await request(origin, false)).status).toBe(400);
  for (const parentMode of ["inactive", "active"]) {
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
  expect(await deps.loadRoute("demo", role)).toEqual({ role, params: { budget_policy: "defer" } });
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
