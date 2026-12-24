import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ guard: vi.fn(), handOver: vi.fn(), acceptWork: vi.fn(), withdraw: vi.fn(), returnWork: vi.fn(), checkResults: vi.fn(), undoAccepted: vi.fn(), acceptByRule: vi.fn(), change: vi.fn(), learn: vi.fn(), advance: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/jarvis/handoff", () => ({ ...m, StaleHandoffError: class extends Error {} }));
vi.mock("@/server/brainstorm/service", () => ({ change: m.change }));
import { askAllAction, checkResultsAction, handoffAction } from "./jarvis-handoff";

const id = "00000000-0000-4000-8000-000000000001", seen = { plan: "2026-12-20T10:00:00.000Z", task: "T1", version: 2 };
beforeEach(() => { Object.values(m).forEach(f => f.mockReset()); m.guard.mockResolvedValue({ familyId: "family" }); m.advance.mockResolvedValue(0); });

it("checks the parent before anything else", async () => {
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(handoffAction(id, seen, { kind: "handOver" })).rejects.toThrow("denied");
  await expect(checkResultsAction(id)).rejects.toThrow("denied");
  await expect(askAllAction(id, true)).rejects.toThrow("denied");
  expect(m.change).not.toHaveBeenCalled();
  expect(m.handOver).not.toHaveBeenCalled();
  expect(m.checkResults).not.toHaveBeenCalled();
});
it("passes the family from the session and refuses unconfirmed or malformed answers", async () => {
  expect(await handoffAction(id, seen, { kind: "handOver" })).toEqual({ status: "ok" });
  expect(m.handOver).toHaveBeenCalledWith("family", id, seen);
  for (const bad of [{ kind: "withdraw" }, { kind: "withdraw", stopped: false }, { kind: "return", remark: " " }, { kind: "accept", actor: "codex" }]) {
    expect((await handoffAction(id, seen, bad as never)).status).toBe("error");
  }
  expect((await handoffAction("x", seen, { kind: "accept" })).status).toBe("error");
  expect(m.withdraw).not.toHaveBeenCalled();
  expect(m.returnWork).not.toHaveBeenCalled();
  expect(m.acceptWork).not.toHaveBeenCalled();
});
it("moves on after an answer, but not after a task was taken back or when asked to ask", async () => {
  await handoffAction(id, seen, { kind: "accept" });
  expect(m.advance).toHaveBeenCalledWith("family", id);
  await handoffAction(id, seen, { kind: "withdraw", stopped: true });
  expect(await askAllAction(id, true)).toEqual({ status: "ok" });
  expect(m.advance).toHaveBeenCalledTimes(1);
  expect(await askAllAction(id, false)).toEqual({ status: "ok" });
  expect(m.advance).toHaveBeenCalledTimes(2);
  expect((await askAllAction(id, "no" as never)).status).toBe("error");
});
it("keeps a saved answer even if the next tasks could not go out", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.advance.mockRejectedValue(new Error("db"));
  expect(await handoffAction(id, seen, { kind: "accept" })).toEqual({ status: "ok" });
});
it("turns a remark into a rule only when asked, and says so when the rule was not saved", async () => {
  await handoffAction(id, seen, { kind: "return", remark: "Додай тест" });
  expect(m.learn).not.toHaveBeenCalled();
  expect((await handoffAction(id, seen, { kind: "return", remark: "д".repeat(501), lesson: true })).status).toBe("error");
  expect(m.returnWork).toHaveBeenCalledTimes(1);
  expect(await handoffAction(id, seen, { kind: "return", remark: "Додай тест", lesson: true })).toEqual({ status: "ok" });
  expect(m.learn).toHaveBeenCalledWith("family", id, seen, "Додай тест");
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.learn.mockRejectedValue(new Error("db"));
  expect(await handoffAction(id, seen, { kind: "undo", remark: "Додай тест", lesson: true })).toMatchObject({ status: "error", stale: true, message: expect.stringContaining("повернуто, але") });
});
