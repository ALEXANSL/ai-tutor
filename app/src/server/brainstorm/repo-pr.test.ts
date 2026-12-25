import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: vi.fn() }));
vi.mock("@/server/brainstorm/service", () => ({ ask: vi.fn(), change: vi.fn(), loadSession: vi.fn() }));
vi.mock("@/server/brainstorm/backlog", () => ({ privateWords: vi.fn() }));
import { prByMark, repoPr } from "./pr-review";

const api = (o: { repo?: string; status?: string; total?: number; runs?: object[]; items?: object[] }) => (async (url: string) => {
  const body = url.includes("/search/") ? { items: o.items ?? [] } : url.endsWith("/status") ? { state: o.status ?? "success", total_count: o.total ?? 1 } : url.includes("check-runs") ? { check_runs: o.runs ?? [] }
    : { html_url: "u", state: "open", draft: false, merged: false, base: { ref: "main" }, head: { sha: "a", repo: { full_name: o.repo ?? "ALEXANSL/ai-tutor" } } };
  return new Response(JSON.stringify(body));
}) as unknown as typeof fetch;

it("calls checks passed only when they are proven", async () => {
  expect((await repoPr(1, api({})))?.checks).toBe("pass");
  expect((await repoPr(1, api({ total: 0, status: "pending" })))?.checks).toBe("wait");
  expect((await repoPr(1, api({ runs: [{ status: "in_progress", conclusion: null }] })))?.checks).toBe("wait");
  expect((await repoPr(1, api({ runs: [{ status: "completed", conclusion: "failure" }] })))?.checks).toBe("fail");
});
it("ignores a stranger's fork and a mark in the middle of a title", async () => {
  const mark = "[jarvis 00000000]";
  expect(await prByMark(mark, api({ repo: "stranger/ai-tutor", items: [{ number: 1, title: `${mark} x` }] }))).toBeNull();
  expect(await prByMark(mark, api({ items: [{ number: 1, title: `x ${mark}` }] }))).toBeNull();
  expect((await prByMark(mark, api({ items: [{ number: 1, title: `${mark} x` }] })))?.number).toBe(1);
});
