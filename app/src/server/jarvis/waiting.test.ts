import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ family: vi.fn(), reads: {} as Record<string, { data: unknown; error: unknown }> }));
vi.mock("@/server/db/family-scope", () => ({
  getFamilyTimezone: async () => "Europe/Helsinki",
  forFamily: (id: string) => {
    m.family(id);
    return { select: () => {
      let field = "";
      const q = { eq: () => q, not: (f: string) => { field = f; return q; }, order: () => q, limit: () => q, returns: async () => m.reads[field] };
      return q;
    } };
  },
}));
import { waitingForParent } from "./waiting";

const row = { id: "r", question: "Питання", title: null, archived: null, plan_at: "2026-12-20T10:00:00.000Z", goal: "Мета", answers: null,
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
