import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ guard: vi.fn(), load: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound: () => { throw Error("not found"); }, useRouter: () => ({}) }));
vi.mock("@/app/actions/brainstorm", () => ({ recordDecisionAction: vi.fn(), withdrawDecisionAction: vi.fn(), answerPlanAction: vi.fn(), addIdeaAction: vi.fn(), updateIdeaAction: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/brainstorm/service", () => ({ loadSession: m.load }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({}), getFamilyTimezone: async () => "Europe/Helsinki" }));
import { newSession } from "@/lib/brainstorm";
import Page from "./page";

const id = "00000000-0000-4000-8000-000000000001";
const page = async (value = id) => renderToStaticMarkup(await Page({ params: Promise.resolve({ id: value }) }));
beforeEach(() => { m.guard.mockReset().mockResolvedValue({ familyId: "family" }); m.load.mockReset(); });

it("checks parent access before reading the discussion", async () => {
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(page()).rejects.toThrow("denied");
  expect(m.load).not.toHaveBeenCalled();
});
it("shows the memory of a real session row and a way back", async () => {
  m.load.mockResolvedValue(newSession(id, "Який формат курсу?", 3, "2026-12-20T10:00:00Z"));
  const out = await page();
  expect(m.load).toHaveBeenCalledWith("family", id);
  expect(out).toContain("Відкрите питання · ти");
  expect(out).toContain(`href="/parent/brainstorm/${id}"`);
});
it("separates a missing discussion from a failed read", async () => {
  m.load.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("not found");
  await expect(page("bad")).rejects.toThrow("not found");
  m.load.mockRejectedValue(new Error("db"));
  expect(await page()).toContain("Не вдалося прочитати пам’ять");
});
