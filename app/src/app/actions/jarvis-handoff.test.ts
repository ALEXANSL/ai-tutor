import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ guard: vi.fn(), handOver: vi.fn(), acceptWork: vi.fn(), withdraw: vi.fn(), returnWork: vi.fn(), checkResults: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/jarvis/handoff", () => ({ ...m, StaleHandoffError: class extends Error {} }));
import { checkResultsAction, handoffAction } from "./jarvis-handoff";

const id = "00000000-0000-4000-8000-000000000001", seen = { plan: "2026-12-20T10:00:00.000Z", task: "T1", version: 2 };
beforeEach(() => { Object.values(m).forEach(f => f.mockReset()); m.guard.mockResolvedValue({ familyId: "family" }); });

it("checks the parent before anything else", async () => {
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(handoffAction(id, seen, { kind: "handOver" })).rejects.toThrow("denied");
  await expect(checkResultsAction(id)).rejects.toThrow("denied");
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
