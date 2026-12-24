import { describe, expect, it, vi } from "vitest";

const select = vi.fn();
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => ({ returns: select }) }) }));

const { backlogPreview, publishBacklogFiles } = await import("./backlog");
import type { BrainstormSession } from "@/lib/brainstorm";

const s = {
  id: "0123456789abcdef-0000", question: "Як Оля вчить історію?", title: "Історія для Олі", createdAt: "2026-12-09T00:00:00Z",
  messages: [{ round: 1, speaker: "alex", text: "Приватний коментар", at: "x" }],
  devPlan: {
    goal: "Уроки історії для Оля", tasks: [{ id: "T1", title: "Карта", owner: "codex", why: "пишіть на a.b@example.com", area: ["app/x"], dependsOn: [], acceptance: ["є"] }],
    needsAlex: [], notes: "Нотатка обговорення", drafter: "anthropic/claude", reviewer: "openai/gpt", costUsd: 0.2, createdAt: "2026-12-09T10:00:00Z",
  },
} as unknown as BrainstormSession;

describe("public backlog", () => {
  it("publishes only tasks, with private bits hidden", async () => {
    select.mockResolvedValue({ data: [{ nickname: "Оля" }] });
    const p = await backlogPreview("fam", s);
    expect(p.paths.md).toBe("docs/backlog/2026-12-09-01234567.md");
    for (const text of [p.markdown, p.json]) {
      expect(text).not.toMatch(/Оля|Олі|example\.com|Приватний коментар|Нотатка обговорення|0\.2|anthropic/);
    }
    expect(p.markdown).toContain("T1. Карта");
    expect(p.hidden).toEqual(expect.arrayContaining(["адреса e-mail", "ім'я дитини"]));
  });

  it("refuses without the token and writes both files with it", async () => {
    select.mockResolvedValue({ data: [] });
    delete process.env.GITHUB_BACKLOG_TOKEN;
    await expect(publishBacklogFiles("fam", s)).rejects.toThrow("ключ GitHub");
    process.env.GITHUB_BACKLOG_TOKEN = "t";
    const calls: string[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url.replace(/^.*contents\//, "")}`);
      return new Response("{}", { status: init?.method === "PUT" ? 201 : 404 });
    }) as unknown as typeof fetch;
    const r = await publishBacklogFiles("fam", s, fake);
    expect(r.url).toBe("https://github.com/ALEXANSL/ai-tutor/blob/main/docs/backlog/2026-12-09-01234567.md");
    expect(calls).toEqual([
      "GET docs/backlog/2026-12-09-01234567.json?ref=main", "PUT docs/backlog/2026-12-09-01234567.json",
      "GET docs/backlog/2026-12-09-01234567.md?ref=main", "PUT docs/backlog/2026-12-09-01234567.md",
    ]);
    delete process.env.GITHUB_BACKLOG_TOKEN;
  });
});
it("never publishes the plan of a private discussion", async () => {
  process.env.GITHUB_BACKLOG_TOKEN = "t";
  const fake = vi.fn();
  await expect(publishBacklogFiles("fam", { ...s, private: true }, fake as never)).rejects.toThrow("приватна розмова");
  expect(fake).not.toHaveBeenCalled();
  delete process.env.GITHUB_BACKLOG_TOKEN;
});
