import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/router", () => ({ callStructured: vi.fn(), defaultRouterDeps: {} }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn(), getFamilyTimezone: vi.fn() }));
vi.mock("@/server/youtube/course-publish", () => ({ queueNewsOnYouTube: vi.fn() }));
vi.mock("@/server/decks/lesson-deck", () => ({ queueLessonDeck: vi.fn(), scheduleDeck: vi.fn() }));
vi.mock("@/server/decks/store", () => ({ getDeck: vi.fn(), updateDeck: vi.fn() }));
vi.mock("@/server/decks/backup", () => ({ saveDeckBackup: vi.fn() }));
vi.mock("@/server/studio/course", () => ({ ensureCourse: vi.fn() }));
vi.mock("@/server/quality/rules", () => ({ ownerRules: async () => "" }));
vi.mock("@/server/ai/seeded-route", () => ({ seededRoute: async (_f: string, role: string) => ({ role, primary_provider: "openai", primary_model: "gpt-5.4", fallback_provider: "anthropic", fallback_model: "claude-opus-5-5", escalation_provider: null, escalation_model: null, economy_provider: null, economy_model: null, params: { max_tokens: 14000 } }) }));
const saved: Record<string, unknown> = {};
vi.mock("./store", () => ({
  NEWS_ISSUE: "news.issue",
  readNewsIssue: async (_f: string, id: string) => saved[id],
  saveNewsIssue: async (_f: string, id: string, issue: object, patch: object) => { saved[id] = JSON.parse(JSON.stringify({ ...issue, ...patch })); return saved[id]; },
  createNewsIssue: vi.fn(), listNewsIssues: vi.fn(), newsIssueId: vi.fn(), readNewsSettings: vi.fn(),
}));
import { runNewsStep, type NewsGatherDeps } from "./issue";
import type { NewsIssue } from "./store";

const week = { start: "2026-12-14", end: "2026-12-20", label: "14–20 грудня 2026" };
const issue = (): NewsIssue => ({ version: 1, week, title: "t", state: "gathering", createdAt: "2026-12-21T07:00:00Z", updatedAt: "2026-12-21T07:00:00Z", verified: [], dropped: [], costUsd: 0 });
const items = [1, 2, 3].map(n => ({ headline: `Новина номер ${n} про моделі`, what: "Компанія випустила нову модель для розробників.", why: "Це важливо.", category: "release", company: "OpenAI", date: "2026-12-16", sourceUrl: `https://openai.com/index/news-${n}`, sourceName: "OpenAI", sourceKind: "official" }));
const deps = (retrieve: NewsGatherDeps["retrieve"]): NewsGatherDeps => ({ start: vi.fn(async () => "resp_abc"), retrieve, loadPrice: vi.fn(async () => null), recordCall: vi.fn(async () => {}), budgetState: vi.fn(async () => "normal" as const) });

describe("weekly news search in OpenAI background mode (2026-12-21)", () => {
  it("starts the search, waits while it runs, then keeps the found news", async () => {
    saved.a = issue();
    let pending = true;
    const d = deps(vi.fn(async () => pending ? { pending: "in_progress" } : { data: { result: { items, notes: "" } }, usage: { inputTokens: 10, outputTokens: 10, webSearches: 12 }, sources: items.map(i => ({ url: i.sourceUrl, title: "" })) }) as NewsGatherDeps["retrieve"]);
    let state = await runNewsStep("f", "a", Date.now() + 270_000, d);
    expect(d.start).toHaveBeenCalledOnce();
    expect(state?.gatherCall?.id).toBe("resp_abc");
    expect(state?.stepAt).toBeUndefined();
    state = await runNewsStep("f", "a", Date.now() + 270_000, d);
    expect(state?.state).toBe("gathering");
    pending = false;
    state = await runNewsStep("f", "a", Date.now() + 50_000, d);
    expect(state?.candidates).toHaveLength(3);
    expect(state?.state).toBe("verifying");
    expect(state?.gatherCall).toBeUndefined();
    expect(d.start).toHaveBeenCalledOnce();
  });
  it("a search that opened no pages is started again, not held", async () => {
    saved.b = { ...issue(), gatherCall: { id: "resp_abc", at: new Date().toISOString() } };
    const d = deps(vi.fn(async () => ({ data: { result: { items: [], notes: "нема доступу" } }, usage: { inputTokens: 1, outputTokens: 1 }, sources: [] })) as NewsGatherDeps["retrieve"]);
    const state = await runNewsStep("f", "b", Date.now() + 270_000, d);
    expect(state?.state).toBe("gathering");
    expect(state?.gatherCall).toBeUndefined();
    expect(state?.failures).toBe(1);
  });
  it("a search stuck for over 40 minutes is started again", async () => {
    saved.c = { ...issue(), gatherCall: { id: "resp_abc", at: new Date(Date.now() - 41 * 60_000).toISOString() } };
    const state = await runNewsStep("f", "c", Date.now() + 270_000, deps(vi.fn(async () => ({ pending: "queued" })) as NewsGatherDeps["retrieve"]));
    expect(state?.gatherCall).toBeUndefined();
    expect(state?.state).toBe("gathering");
  });
  it("a family at its budget limit starts no new search", async () => {
    saved.d = issue();
    const d = { ...deps(vi.fn() as unknown as NewsGatherDeps["retrieve"]), budgetState: vi.fn(async () => "hard_stop" as const) };
    const state = await runNewsStep("f", "d", Date.now() + 270_000, d);
    expect(d.start).not.toHaveBeenCalled();
    expect(state?.state).toBe("gathering");
    expect(state?.error).toMatch(/budget/);
  });
  it("a search that ended without an answer is started again", async () => {
    saved.e = { ...issue(), gatherCall: { id: "resp_abc", at: new Date().toISOString() } };
    const state = await runNewsStep("f", "e", Date.now() + 270_000, deps(vi.fn(async () => ({ ended: "failed" })) as NewsGatherDeps["retrieve"]));
    expect(state?.gatherCall).toBeUndefined();
    expect(state?.state).toBe("gathering");
  });
});
