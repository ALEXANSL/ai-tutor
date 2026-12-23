import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const calls = vi.hoisted(() => ({ guard: vi.fn(), sessions: vi.fn(), budget: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: calls.guard }));
vi.mock("@/server/brainstorm/service", () => ({ listSessions: calls.sessions }));
vi.mock("@/server/ai/store", () => ({ getBudget: calls.budget }));
import JarvisPage from "./page";

beforeEach(() => {
  vi.resetAllMocks();
  calls.guard.mockResolvedValue({ familyId: "private-family" });
  calls.sessions.mockResolvedValue([]);
  calls.budget.mockResolvedValue({ spentUsd: 92, limitUsd: 100, month: "2026-12" });
});
it("requires parent access before reading the catalog or money", async () => {
  calls.guard.mockRejectedValueOnce(new Error("denied"));
  await expect(JarvisPage()).rejects.toThrow("denied");
  expect(calls.sessions).not.toHaveBeenCalled();
  expect(calls.budget).not.toHaveBeenCalled();
});
it("still shows the warning when the catalog is unavailable", async () => {
  calls.sessions.mockRejectedValueOnce(new Error("db"));
  const html = renderToStaticMarkup(await JarvisPage());
  expect(calls.sessions).toHaveBeenCalledWith("private-family");
  expect(calls.budget).toHaveBeenCalledWith("private-family");
  expect(html).toContain("Не вдалося прочитати");
  expect(html).toContain("Залишилося до 10%");
});
it("keeps the discussion usable on budget failure with no fake zero", async () => {
  calls.budget.mockRejectedValueOnce(new Error("db"));
  calls.sessions.mockResolvedValueOnce([{ id: "abc", title: "Review", state: "paused", round: 1 }]);
  const html = renderToStaticMarkup(await JarvisPage());
  expect(html).toContain("Дані бюджету недоступні");
  expect(html).not.toContain("<progress");
  expect(html).toContain("/parent/brainstorm/abc?origin=jarvis");
});
