import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ guard: vi.fn(), handOver: vi.fn(), acceptWork: vi.fn(), withdraw: vi.fn(), returnWork: vi.fn(), checkResults: vi.fn(), undoAccepted: vi.fn(), acceptByRule: vi.fn(), change: vi.fn(), learn: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/jarvis/handoff", () => ({ ...m, StaleHandoffError: class extends Error {} }));
vi.mock("@/server/brainstorm/service", () => ({ change: m.change }));
import { checkResultsAction, grantAction, handoffAction } from "./jarvis-handoff";

const id = "00000000-0000-4000-8000-000000000001", seen = { plan: "2026-12-20T10:00:00.000Z", task: "T1", version: 2 };
beforeEach(() => { Object.values(m).forEach(f => f.mockReset()); m.guard.mockResolvedValue({ familyId: "family" }); });

it("checks the parent before anything else", async () => {
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(handoffAction(id, seen, { kind: "handOver" })).rejects.toThrow("denied");
  await expect(checkResultsAction(id)).rejects.toThrow("denied");
  await expect(grantAction(id, null, { kind: "revoke" })).rejects.toThrow("denied");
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
it("gives a right only within the offered limits", async () => {
  const terms = { mode: "report" as const, owners: ["codex" as const], days: 30, max: 5 };
  expect(await grantAction(id, null, { kind: "grant", terms })).toEqual({ status: "ok" });
  expect(m.change).toHaveBeenCalledWith("family", id, expect.any(Function));
  expect(await grantAction(id, null, { kind: "decline" })).toEqual({ status: "ok" });
  m.change.mockClear();
  for (const bad of [{ ...terms, days: 3650 }, { ...terms, max: 1000 }, { ...terms, owners: [] }, { ...terms, owners: ["gemini"] }, { ...terms, mode: "ask" }, { ...terms, publish: true }]) {
    expect((await grantAction(id, null, { kind: "grant", terms: bad } as never)).status).toBe("error");
  }
  expect(m.change).not.toHaveBeenCalled();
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
