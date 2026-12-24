import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrainstormSession } from "@/lib/brainstorm";

let session: BrainstormSession;
const ask = vi.fn();
vi.mock("@/server/brainstorm/service", () => ({
  ask: (...a: unknown[]) => ask(...a),
  loadSession: async () => session,
  change: async (_f: string, _id: string, apply: (s: BrainstormSession) => BrainstormSession) => { session = { ...apply(session) }; return session; },
}));
vi.mock("@/server/brainstorm/backlog", () => ({ privateWords: async () => ["Оля"] }));
vi.mock("@/server/supabase/clients", () => ({
  createServiceClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ like: () => ({ limit: async () => ({ data: [{ family_id: "fam", id: session.id }], error: null }) }) }) }) }) }),
}));

const { reviewPr } = await import("./pr-review");

const ID = "0a1b2c3d-0000-4000-8000-000000000000";
function fresh(): BrainstormSession {
  return {
    id: ID, question: "q", state: "finished", round: 3, pauseAt: 3, roundsPerCycle: 5, costCapUsd: 3, costUsd: 1, messages: [], createdAt: "x", updatedAt: "x",
    devPlan: { goal: "Мета", tasks: [{ id: "T1", title: "Карта", owner: "codex", why: "", area: ["app/x"], dependsOn: [], acceptance: ["є"] }], needsAlex: [], notes: "", drafter: "a", reviewer: "b", costUsd: 0, createdAt: "x", autoReview: true },
  } as BrainstormSession;
}

function gh(pr: Partial<{ title: string; repo: string; state: string; sha: string }> = {}) {
  const calls: string[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url.replace("https://api.github.com/repos/ALEXANSL/ai-tutor", "")}`);
    if (init?.method === "POST") return Response.json({ html_url: "https://github.com/c/1" });
    const accept = (init?.headers as Record<string, string>)?.Accept;
    if (accept?.includes("diff")) return new Response("diff --git a/app/x.ts b/app/x.ts\n+code Оля\n");
    return Response.json({ number: 7, title: pr.title ?? `[plan 0a1b2c3d T1] Карта`, body: "опис", state: pr.state ?? "open", html_url: "u", head: { sha: pr.sha ?? "abc1234", repo: { full_name: pr.repo ?? "ALEXANSL/ai-tutor" } } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe("PR cross-review", () => {
  beforeEach(() => {
    session = fresh();
    ask.mockReset();
    ask.mockImplementation(async (_f: string, _s: string, agent: string) => {
      if (agent === "gemini") throw new Error("down");
      return { result: { verdict: agent === "gpt" ? "changes" : "approve", summary: "ок", findings: agent === "gpt" ? [{ severity: "major", where: "app/x.ts", problem: "Оля в коді", fix: "прибрати" }] : [] }, model: `${agent}/m`, costUsd: 0.1 };
    });
    process.env.GITHUB_BACKLOG_TOKEN = "t";
  });

  it("reviews once per commit, saves the result and posts one redacted comment", async () => {
    const { impl, calls } = gh();
    const r = await reviewPr(7, { fetchImpl: impl });
    expect(r.status).toBe("done");
    if (r.status !== "done") return;
    expect(r.review.verdict).toBe("changes");
    expect(r.review.missed).toEqual(["gemini"]);
    expect(r.review.commentUrl).toBe("https://github.com/c/1");
    expect(session.costUsd).toBeCloseTo(1.2);
    expect(ask.mock.calls[0]![5]).toBe("code_review");
    const post = calls.find(c => c.startsWith("POST"));
    expect(post).toBe("POST /issues/7/comments");
    const again = await reviewPr(7, { fetchImpl: gh().impl });
    expect(again).toEqual({ status: "skip", reason: "цей коміт уже перевірено" });
    expect((await reviewPr(7, { fetchImpl: gh({ sha: "def5678" }).impl })).status).toBe("done");
    expect(session.prReviews).toHaveLength(2);
  });

  it("does not pay for strangers' PRs, unknown titles, closed PRs or when Alex switched it off", async () => {
    expect((await reviewPr(7, { fetchImpl: gh({ repo: "someone/fork" }).impl })).status).toBe("skip");
    expect((await reviewPr(7, { fetchImpl: gh({ title: "Fix" }).impl })).status).toBe("skip");
    expect((await reviewPr(7, { fetchImpl: gh({ state: "closed" }).impl })).status).toBe("skip");
    session.devPlan!.autoReview = false;
    expect((await reviewPr(7, { fetchImpl: gh().impl })).status).toBe("skip");
    expect((await reviewPr(7, { fetchImpl: gh().impl, familyId: "fam" })).status).toBe("done");
    expect((await reviewPr(7, { fetchImpl: gh({ sha: "x2" }).impl, familyId: "other" })).status).toBe("skip");
    expect(ask).toHaveBeenCalledTimes(3);
    session = { ...fresh(), private: true };
    const { impl, calls } = gh();
    expect((await reviewPr(7, { fetchImpl: impl, familyId: "fam" })).status).toBe("skip");
    expect(calls.some(c => c.startsWith("POST"))).toBe(false);
    expect(ask).toHaveBeenCalledTimes(3);
  });
});
it("reads evidence only from this repository's own, not abandoned pull requests", async () => {
  session = fresh();
  const item = (number: number, title: string, state = "open", merged_at: string | null = null) => ({ number, title, html_url: "u", state, pull_request: { merged_at } });
  const impl = (async (url: string) => {
    if (url.includes("/search/")) return Response.json({ items: [item(1, "[plan 0a1b2c3d T1] а"), item(2, "[plan 0a1b2c3d T2] б", "closed"), item(3, "[plan 0a1b2c3d T3] в", "closed", "x"), item(4, "[plan 0a1b2c3d T4] г"), item(5, "[plan 0a1b2c3d] д")] });
    const pull = url.match(/pulls\/(\d)/)?.[1];
    if (pull) return Response.json({ merged: pull === "3", base: { ref: "main" }, head: { sha: `s${pull}`, ref: `codex/${pull}`, repo: { full_name: pull === "4" ? "stranger/fork" : "ALEXANSL/ai-tutor" } } });
    return Response.json({ commit: { committer: { date: "2026-12-24T10:00:00Z" } } });
  }) as unknown as typeof fetch;
  const { planEvidence } = await import("./pr-review");
  expect(await planEvidence(session, impl)).toEqual([
    { number: 1, taskId: "T1", branch: "codex/1", committedAt: "2026-12-24T10:00:00Z", sha: "s1", merged: false },
    { number: 3, taskId: "T3", branch: "codex/3", committedAt: "2026-12-24T10:00:00Z", sha: "s3", merged: true },
  ]);
});
