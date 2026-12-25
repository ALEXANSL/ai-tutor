import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ mark: vi.fn(), comment: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/brainstorm/pr-review", () => ({ prByMark: m.mark, commentPr: m.comment }));
import { connected, julesResult, send } from "./dev-agents";

beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(() => vi.unstubAllEnvs());
const answers = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const toClaude = () => send("claude", "[jarvis 0000aaaa]", "Таємна назва", "Таємний текст");

it("tells Claude only the number of the order: the repository is public", async () => {
  m.mark.mockResolvedValue({ number: 5, state: "open" }); m.comment.mockResolvedValue("https://github.com/c");
  expect(await toClaude()).toEqual({ result: "sent", url: "https://github.com/c" });
  expect(m.comment.mock.calls[0]![1]).toContain("[jarvis 0000aaaa]");
  expect(JSON.stringify(m.comment.mock.calls)).not.toMatch(/Таємн/u);
});

it("says so when the queue is closed or GitHub is silent", async () => {
  m.mark.mockResolvedValueOnce({ number: 5, state: "closed" });
  expect(await toClaude()).toMatchObject({ result: "failed", error: expect.stringContaining("закрита") });
  m.mark.mockRejectedValueOnce(new Error("timeout"));
  expect(await toClaude()).toMatchObject({ result: "failed" });
  expect(m.comment).not.toHaveBeenCalled();
});

it("needs only the GitHub key for Claude", () => {
  vi.stubEnv("GITHUB_BACKLOG_TOKEN", ""); expect(connected().claude).toBe(false);
  vi.stubEnv("GITHUB_BACKLOG_TOKEN", "test"); expect(connected().claude).toBe(true);
});

it("tells a refusal of Jules from a lost answer", async () => {
  vi.stubEnv("JULES_API_KEY", "test-key");
  const go = (f: typeof fetch) => send("gemini", "[jarvis 0000aaaa]", "T", "x", f);
  expect(await go(answers(429))).toMatchObject({ result: "failed", error: expect.stringContaining("ліміт") });
  expect(await go(answers(503))).toEqual({ result: "unsure" });
});

it("reads the pull request of Jules only from this repository", async () => {
  vi.stubEnv("JULES_API_KEY", "test-key");
  const pr = (url: string) => julesResult("sessions/1", answers(200, { outputs: [{ pullRequest: { url } }] }));
  expect(await pr("https://github.com/ALEXANSL/ai-tutor/pull/77")).toEqual({ pr: 77 });
  expect(await pr("https://github.com/other/repo/pull/77")).toEqual({});
  expect(await julesResult("sessions/1", answers(200, { state: "FAILED" }))).toEqual({ failed: true });
});
