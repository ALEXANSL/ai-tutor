import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ parent: vi.fn(), read: vi.fn(), save: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: f.parent }));
vi.mock("@/server/lesson-hub/rules", () => ({ learningRules: f.read, saveLearningRules: f.save }));
import { pauseLearningRulesAction, saveLearningRulesAction } from "./learning-rules";
const form = (values: Record<string, string>) => { const data = new FormData(); Object.entries(values).forEach(([key, value]) => data.set(key, value)); return data; };
beforeEach(() => { vi.resetAllMocks(); f.parent.mockResolvedValue({ familyId: "family" }); f.read.mockResolvedValue({ all: { lesson: true }, subjects: {}, offOn: "2027-01-11" }); });

it("saves general and own rules, keeps the pause and ignores unknown fields", async () => {
  expect((await saveLearningRulesAction({ status: "idle" }, form({ "all:lesson": "yes", "all:mission": "no", "math:lesson": "no", "math:mission": "", "math:pin": "yes" }))).status).toBe("ok");
  expect(f.save).toHaveBeenCalledWith("family", { all: { lesson: true, mission: false }, subjects: { math: { lesson: false } }, offOn: "2027-01-11" });
});
it("lets only the parent change or pause the rules", async () => {
  f.parent.mockRejectedValue(new Error("denied"));
  await expect(saveLearningRulesAction({ status: "idle" }, form({ "all:lesson": "no" }))).rejects.toThrow("denied");
  await expect(pauseLearningRulesAction(form({ pause: "on" }))).rejects.toThrow("denied");
  expect(f.save).not.toHaveBeenCalled();
});
