import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ guard: vi.fn(), change: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/brainstorm/service", () => ({ change: m.change }));
vi.mock("@/server/brainstorm/materials", () => ({}));
vi.mock("@/server/brainstorm/pr-review", () => ({}));
vi.mock("@/server/brainstorm/backlog", () => ({}));
import { newSession } from "@/lib/brainstorm";
import { recordDecisionAction, withdrawDecisionAction } from "./brainstorm";

const room = "00000000-0000-4000-8000-000000000001", id = "00000000-0000-4000-8000-000000000002";
beforeEach(() => { m.guard.mockReset().mockResolvedValue({ familyId: "family" }); m.change.mockReset().mockResolvedValue({}); });

it("lets only the parent record or cancel a decision", async () => {
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(recordDecisionAction(room, { id, text: "Коротко" })).rejects.toThrow("denied");
  await expect(withdrawDecisionAction(room, id)).rejects.toThrow("denied");
  expect(m.change).not.toHaveBeenCalled();
});
it("saves in the parent's own family and changes nothing but the decisions", async () => {
  expect(await recordDecisionAction(room, { id, text: " Коротко " })).toEqual({ status: "ok" });
  const [familyId, sessionId, apply] = m.change.mock.calls[0]!;
  expect([familyId, sessionId]).toEqual(["family", room]);
  const before = newSession(room, "Питання?", 3, "2026-12-20T10:00:00Z");
  const { decisions, ...rest } = apply(before);
  expect(rest).toEqual(before);
  expect(decisions).toMatchObject([{ id, text: "Коротко" }]);
});
it("rejects malformed input and reports a failed save", async () => {
  for (const bad of [{ id: "x", text: "Коротко" }, { id, text: "  " }, { id, text: "а".repeat(2001) }, { id, text: "Коротко", from: "<b>" }]) {
    expect((await recordDecisionAction(room, bad)).status).toBe("error");
  }
  expect((await withdrawDecisionAction("x", id)).status).toBe("error");
  expect(m.change).not.toHaveBeenCalled();
  m.change.mockRejectedValue(new Error("Сесію не знайдено."));
  expect(await withdrawDecisionAction(room, id)).toEqual({ status: "error", message: "Сесію не знайдено." });
});
