import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ review: vi.fn(), room: vi.fn(), check: vi.fn(), rule: vi.fn(), advance: vi.fn(), jobs: [] as Promise<void>[] }));
vi.mock("next/server", async load => ({ ...await load<object>(), after: (f: () => Promise<void>) => { m.jobs.push(f()); } }));
vi.mock("@/server/brainstorm/pr-review", () => ({ reviewPr: m.review, planRoomOf: m.room }));
vi.mock("@/server/jarvis/handoff", () => ({ checkResults: m.check, acceptByRule: m.rule, advance: m.advance }));
import { POST } from "./route";

const call = async (body: unknown) => {
  const res = await POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }) as never);
  await Promise.all(m.jobs);
  return res.status;
};
const plan = { devPlan: { createdAt: "a" }, planAnswers: [{ plan: "a", status: "approved" }], handoffs: [{}], id: "r" };
beforeEach(() => { m.jobs = []; m.review.mockReset().mockResolvedValue({ status: "skip", reason: "" }); m.room.mockReset(); m.check.mockReset(); m.rule.mockReset(); m.advance.mockReset(); });

it("records a handed-over task's result for the plan's own family", async () => {
  m.room.mockResolvedValue({ familyId: "fam", room: plan });
  expect(await call({ pr: 7, familyId: "other" })).toBe(202);
  expect(m.check).toHaveBeenCalledWith("fam", "r");
  expect(m.review).toHaveBeenCalledWith(7);
  expect(m.rule).toHaveBeenCalledWith("fam", "r");
  expect(m.advance.mock.invocationCallOrder[0]).toBeGreaterThan(m.rule.mock.invocationCallOrder[0]!);
  expect(m.rule.mock.invocationCallOrder[0]).toBeGreaterThan(m.review.mock.invocationCallOrder[0]!);
});
it("leaves strangers, private rooms, unapproved plans and untouched tasks alone", async () => {
  for (const found of [null, { familyId: "fam", room: { ...plan, private: true } }, { familyId: "fam", room: { ...plan, planAnswers: [] } }, { familyId: "fam", room: { ...plan, handoffs: undefined } }]) {
    m.room.mockResolvedValue(found);
    await call({ pr: 7 });
  }
  expect(await call({ pr: "7" })).toBe(400);
  expect(m.check).not.toHaveBeenCalled();
  expect(m.rule).not.toHaveBeenCalled();
});
it("still reviews when the result could not be recorded", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.room.mockRejectedValue(new Error("GitHub 500"));
  await call({ pr: 7 });
  expect(m.review).toHaveBeenCalledOnce();
});
