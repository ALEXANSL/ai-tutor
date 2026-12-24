import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ guard: vi.fn(), addLesson: vi.fn(), changeLesson: vi.fn(), deleteLesson: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/jarvis/lessons", () => ({ ...m, StaleLessonError: class extends Error {} }));
import { addLessonAction, changeLessonAction, deleteLessonAction } from "./jarvis-lessons";

const id = "00000000-0000-4000-8000-000000000001";
beforeEach(() => { Object.values(m).forEach(f => f.mockReset()); m.guard.mockResolvedValue({ familyId: "family" }); });
it("lets only the parent teach", async () => {
  m.guard.mockRejectedValue(new Error("denied"));
  for (const call of [() => addLessonAction({ id, text: "Правило", owners: ["codex"] }), () => changeLessonAction(id, 1, { kind: "off" }), () => deleteLessonAction(id)]) await expect(call()).rejects.toThrow("denied");
  expect(m.addLesson).not.toHaveBeenCalled();
});
it("uses the family from the session and refuses malformed input", async () => {
  expect(await addLessonAction({ id, text: " Правило ", owners: ["codex"] })).toEqual({ status: "ok" });
  expect(m.addLesson).toHaveBeenCalledWith("family", { id, text: "Правило", owners: ["codex"] });
  expect((await addLessonAction({ id, text: "Правило", owners: [] })).status).toBe("error");
  expect((await changeLessonAction(id, 0, { kind: "off" })).status).toBe("error");
  expect((await changeLessonAction(id, 1, { kind: "owners", owners: [] })).status).toBe("error");
  expect(m.changeLesson).not.toHaveBeenCalled();
});
