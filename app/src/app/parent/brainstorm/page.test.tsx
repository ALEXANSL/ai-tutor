import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ guard: vi.fn(), list: vi.fn(), said: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/brainstorm/service", () => ({ listSessions: m.list, loadSession: vi.fn() }));
vi.mock("@/server/brainstorm/search", () => ({ DEEP_SEARCH_LIMIT: 200, searchableFragments: m.said }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({}), getFamilyTimezone: async () => "Europe/Helsinki" }));
vi.mock("@/components/parent/brainstorm/NewBrainstormForm", () => ({ NewBrainstormForm: () => null }));
import Page from "./page";

const item = (id: string, state: string) => ({ id, question: `Питання ${id}`, title: `Тема ${id}`, state, round: 1, costUsd: 0, createdAt: "2026-12-20T10:00:00Z", updatedAt: "2026-12-20T10:00:00Z" });
const page = async (params: Record<string, string>) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));
beforeEach(() => {
  m.guard.mockReset().mockResolvedValue({ familyId: "family" });
  m.list.mockReset().mockResolvedValue([item("a", "paused"), item("b", "finished")]);
  m.said.mockReset().mockResolvedValue({ limited: false, byRoom: new Map([["b", [{ kind: "comment", text: "Озвучення після сценарію", at: "2026-12-20T10:00:00Z" }]]]) });
});

it("reads the content of discussions only for a search and only for a parent", async () => {
  await page({});
  expect(m.said).not.toHaveBeenCalled();
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(page({ q: "озвучення" })).rejects.toThrow("denied");
  expect(m.said).not.toHaveBeenCalled();
});
it("finds the parent's own comment and shows the fragment", async () => {
  const out = await page({ q: "озвученням", view: "all" });
  expect(m.said).toHaveBeenCalledWith("family");
  expect(out).toContain("Твій коментар");
  expect(out).toContain("Озвучення після сценарію");
  expect(out).not.toContain("Тема a");
});
it("points to matches in the archive from the current tab", async () => {
  expect(await page({ q: "озвучення" })).toContain("Ще знайдено в інших розділах: 1");
});
it("answers an ordinary question, and says when the match is only near", async () => {
  const asked = await page({ q: "Що ми вирішили про озвучення?", view: "all" });
  expect(asked).toContain("Найкращі збіги");
  expect(asked).toContain("Озвучення після сценарію");
  const near = await page({ q: "озвученя музика", view: "all" });
  expect(near).toContain("Точного збігу немає");
});
it("says when the content could not be searched", async () => {
  m.said.mockRejectedValue(new Error("db"));
  const out = await page({ q: "тема", view: "all" });
  expect(out).toContain("Зміст обговорень зараз недоступний");
  expect(out).toContain("Тема a");
});
