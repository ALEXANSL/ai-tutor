import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ family: vi.fn(), reads: {} as Record<string, { data: unknown; error: unknown }> }));
vi.mock("@/server/db/family-scope", () => ({
  getFamilyTimezone: async () => "Europe/Helsinki",
  forFamily: (id: string) => {
    m.family(id);
    return { select: () => {
      let field = "";
      const q = { eq: () => q, not: (f: string) => { field = f; return q; }, order: () => q, limit: () => q, returns: async () => m.reads[field] ?? { data: [], error: null } };
      return q;
    } };
  },
}));
const tasks = vi.hoisted(() => vi.fn());
vi.mock("./handoff", () => ({ tasksForParent: tasks }));
import { waitingForParent } from "./waiting";

beforeEach(() => { tasks.mockReset().mockResolvedValue([]); });

const row = { id: "r", question: "Питання", title: null, archived: null, dev_plan: { createdAt: "2026-12-20T10:00:00.000Z", goal: "Мета", tasks: [], needsAlex: ["Купити домен?"] }, answers: null,
  ideas: [{ id: "i", text: "Ідея", due: "2026-12-25", at: "2026-12-20T10:00:00.000Z" }] };

it("reminds once of a discussion found by both reads, by the family's own calendar", async () => {
  m.reads = { "payload->devPlan": { data: [row], error: null }, "payload->ideas": { data: [row], error: null } };
  expect((await waitingForParent("family", new Date("2026-12-24T21:00:00Z"))).map(w => w.kind)).toEqual(["plan"]);
  expect((await waitingForParent("family", new Date("2026-12-24T22:30:00Z"))).map(w => w.kind)).toEqual(["idea", "plan"]);
  expect(m.family.mock.calls.every(([id]) => id === "family")).toBe(true);
});
it("fails instead of showing half of the list", async () => {
  m.reads = { "payload->devPlan": { data: [row], error: null }, "payload->ideas": { data: null, error: { message: "x" } } };
  await expect(waitingForParent("family")).rejects.toThrow();
});
it("does not remind of a private discussion", async () => {
  m.reads = { "payload->devPlan": { data: [{ ...row, private: true }], error: null }, "payload->ideas": { data: [{ ...row, private: true }], error: null } };
  expect(await waitingForParent("family", new Date("2027-01-24T21:00:00Z"))).toEqual([]);
});
it("adds results and tasks to recall, on the family's own day", async () => {
  m.reads = { "payload->handoffs": { data: [{ ...row, answers: [{ plan: row.dev_plan.createdAt, status: "approved", at: row.dev_plan.createdAt }], ideas: null, handoffs: [] }], error: null } };
  tasks.mockResolvedValue([{ key: "t", roomId: "r", kind: "result", text: "T1. Крок", at: "2026-12-24T22:30:00.000Z" }]);
  expect(await waitingForParent("family")).toEqual([{ key: "t", roomId: "r", room: "Питання", kind: "result", text: "T1. Крок", since: "2026-12-25" }]);
  expect(tasks).toHaveBeenCalledWith("family", [expect.objectContaining({ id: "r", plan: row.dev_plan.createdAt, approved: true })], expect.any(Date));
  tasks.mockRejectedValue(new Error("db"));
  await expect(waitingForParent("family")).rejects.toThrow("db");
});
it("brings back a discussion that stopped while the parent was away", async () => {
  const talk = { ...row, dev_plan: null, ideas: null, awaits: true, round: 3, verdict: null, updated: "2026-12-24T22:30:00.000Z" };
  m.reads = { "payload->awaits": { data: [talk], error: null } };
  expect(await waitingForParent("family")).toEqual([{ key: "r-talk", roomId: "r", room: "Питання", kind: "talk", text: "Питання", since: "2026-12-25", reason: "Обговорили 3 раунди, спільної думки ще немає. Дозволь ще або підсумуй." }]);
  m.reads = { "payload->awaits": { data: [{ ...talk, verdict: "**Робимо** так" }], error: null } };
  expect((await waitingForParent("family"))[0]!.reason).toBe("Робимо так");
  m.reads = { "payload->awaits": { data: [{ ...talk, private: true }], error: null } };
  expect(await waitingForParent("family")).toEqual([]);
});
