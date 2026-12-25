import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { connected, julesResult, send } from "./dev-agents";

const URL_OK = "https://api.anthropic.com/v1/claude_code/routines/trig_test/fire";
const on = (url = URL_OK) => { vi.stubEnv("CLAUDE_ROUTINE_URL", url); vi.stubEnv("CLAUDE_ROUTINE_TOKEN", "test-token"); };
afterEach(() => vi.unstubAllEnvs());
const answers = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

it("sends once and returns the link to the work", async () => {
  on();
  const f = answers(200, { claude_code_session_url: "https://claude.ai/code/session_1" });
  expect(await send("claude", "T", "зроби", f)).toEqual({ result: "sent", url: "https://claude.ai/code/session_1" });
  expect(f).toHaveBeenCalledTimes(1);
  expect(f).toHaveBeenCalledWith(URL_OK, expect.objectContaining({ body: JSON.stringify({ text: "зроби" }) }));
});

it("never gives the token to another address", async () => {
  on("https://example.com/v1/claude_code/routines/trig_test/fire");
  const f = answers(200);
  expect(connected().claude).toBe(false);
  expect((await send("claude", "T", "x", f)).result).toBe("failed");
  expect(f).not.toHaveBeenCalled();
});

it("tells a refusal from a lost answer", async () => {
  on();
  expect(await send("claude", "T", "x", answers(401))).toMatchObject({ result: "failed" });
  expect(await send("claude", "T", "x", answers(429))).toMatchObject({ result: "failed", error: expect.stringContaining("ліміт") });
  expect(await send("claude", "T", "x", answers(503))).toEqual({ result: "unsure" });
  expect(await send("claude", "T", "x", (async () => { throw new Error("timeout"); }) as unknown as typeof fetch)).toEqual({ result: "unsure" });
});

it("reads the pull request of Jules only from this repository", async () => {
  vi.stubEnv("JULES_API_KEY", "test-key");
  const pr = (url: string) => julesResult("sessions/1", answers(200, { outputs: [{ pullRequest: { url } }] }));
  expect(await pr("https://github.com/ALEXANSL/ai-tutor/pull/77")).toEqual({ pr: 77 });
  expect(await pr("https://github.com/other/repo/pull/77")).toEqual({});
  expect(await julesResult("sessions/1", answers(200, { state: "FAILED" }))).toEqual({ failed: true });
});
