import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const stubs = vi.hoisted(() => ({
  auth: vi.fn(), names: vi.fn(), limit: vi.fn(), left: vi.fn(), call: vi.fn(), Blocked: class extends Error {},
}));
vi.mock("@/server/auth/session", () => ({ getSessionContext: stubs.auth }));
vi.mock("@/server/brainstorm/backlog", () => ({ privateWords: stubs.names }));
vi.mock("@/server/jarvis/voice-limit", () => ({ voiceLimitReached: stubs.limit }));
vi.mock("@/server/ai/types", () => ({ BudgetBlockedError: stubs.Blocked }));
vi.mock("@/server/ai/providers/elevenlabs", () => ({ ELEVENLABS_LOW_CHARS: 1000, elevenLabsCharactersLeft: stubs.left }));
vi.mock("@/server/ai/router", () => ({ callAudio: stubs.call, defaultRouterDeps: {} }));

const origin = "https://demo.example";
const say = (text = "Привіт!", from = origin) => POST(new Request(origin + "/api/parent/mia/speech", {
  method: "POST", headers: { origin: from, "content-type": "application/json" }, body: JSON.stringify({ consent: true, text }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MIA_VOICE_AI", "");
  stubs.auth.mockResolvedValue({ kind: "user", role: "parent", familyId: "demo" });
  stubs.names.mockResolvedValue(["Оля"]);
  stubs.limit.mockResolvedValue(false);
  stubs.left.mockResolvedValue(5000);
  stubs.call.mockResolvedValue({ result: { audioBase64: Buffer.from("звук").toString("base64"), mimeType: "audio/mpeg" } });
});
afterEach(() => { vi.unstubAllEnvs(); });

it("says a line without the child's name and counts it in the live talk's monthly limit", async () => {
  const response = await say("Поговоримо з Олею.");
  expect(response.headers.get("content-type")).toBe("audio/mpeg");
  expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("звук");
  const [role, request, ctx, deps] = stubs.call.mock.calls[0]!;
  expect(role).toBe("mia_voice");
  expect(request.text).toBe("Поговоримо з дитина.");
  expect(ctx).toEqual({ familyId: "demo" });
  // One provider with a known price: no silent second paid voice, no call recorded as free.
  expect(await deps.loadRoute("demo", role)).toMatchObject({ role, primary_provider: "elevenlabs", fallback_provider: null });
  expect((await deps.loadPrice()).input_usd_per_mtok).toBeGreaterThan(0);
});

it("pays nothing without the right, after the limit, or when the characters are needed for lessons", async () => {
  expect((await say("Привіт!", "https://other.example")).status).toBe(403);
  expect((await say("а".repeat(401))).status).toBe(400);
  stubs.auth.mockResolvedValueOnce({ kind: "user", role: "child", parentMode: "none" });
  expect((await say()).status).toBe(403);
  stubs.limit.mockResolvedValueOnce(true);
  expect((await say()).status).toBe(402);
  stubs.left.mockResolvedValueOnce(999);
  expect((await say()).status).toBe(402);
  stubs.names.mockRejectedValueOnce(new Error("db"));
  expect((await say()).status).toBe(503);
  vi.stubEnv("MIA_VOICE_AI", "disabled");
  expect((await say()).status).toBe(404);
  expect(stubs.call).not.toHaveBeenCalled();
  vi.stubEnv("MIA_VOICE_AI", "");
  stubs.call.mockRejectedValueOnce(new stubs.Blocked("stop"));
  expect((await say()).status).toBe(402);
});
