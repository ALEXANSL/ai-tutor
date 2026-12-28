import { beforeEach, expect, it, vi } from "vitest";

const { guard, remember } = vi.hoisted(() => ({ guard: vi.fn(), remember: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: guard }));
vi.mock("@/server/jarvis/recall", () => ({ rememberFor: remember }));
import { readMiaDecisions } from "./mia-memory";

beforeEach(() => {
  vi.resetAllMocks();
  guard.mockResolvedValue({ via: "account", familyId: "demo-family" });
  remember.mockResolvedValue([{ id: "demo-room", title: "Голос", kind: "decision", text: "Пауза після фрази", at: "2026-12-20" }]);
});

it("reads only the authenticated family's memory for an explicit question", async () => {
  expect(await readMiaDecisions("Що ми вирішили про голос?")).toEqual({ status: "ok", found: [{ id: "demo-room", title: "Голос", kind: "decision", text: "Пауза після фрази", at: "2026-12-20" }] });
  expect(remember).toHaveBeenCalledExactlyOnceWith("demo-family", "Що ми вирішили про голос?");
});
it("answers in the parent's PIN mode too, where the discussions themselves are already open", async () => {
  guard.mockResolvedValueOnce({ via: "tablet", familyId: "demo-family" });
  expect((await readMiaDecisions("Що ми вирішили про голос?")).status).toBe("ok");
});
it("never reads memory without parent access or for an ordinary request", async () => {
  guard.mockRejectedValueOnce(new Error("denied"));
  await expect(readMiaDecisions("Що ми вирішили про голос?")).rejects.toThrow("denied");
  expect(await readMiaDecisions("Створи курс про гори")).toEqual({ status: "unavailable" });
  expect(remember).not.toHaveBeenCalled();
});
it("distinguishes empty results from read errors", async () => {
  remember.mockResolvedValueOnce([]);
  expect(await readMiaDecisions("Що ми вирішили?")).toEqual({ status: "ok", found: [] });
  remember.mockRejectedValueOnce(new Error("demo"));
  expect(await readMiaDecisions("Що ми вирішили?")).toEqual({ status: "unavailable" });
});
