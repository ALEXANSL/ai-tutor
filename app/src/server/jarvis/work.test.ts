import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/studio/drafts", () => ({ STUDIO_FORM_DRAFT: "d" }));
vi.mock("@/server/scenarios/service", () => ({ SCENARIO_SERIES: "s" }));
vi.mock("./dev", () => ({ listOrders: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn() }));
import { seriesItem, studioTurn } from "./work";

it("knows whose turn it is in a studio", () => {
  expect(studioTurn({ state: "plan_ready", lessonCount: 6 })).toBe("you");
  expect(studioTurn({ state: "plan_ready", lessonCount: 1 })).toBeNull();
  expect(studioTurn({ state: "generating", lessonCount: 1 })).toBe("agents");
  expect(studioTurn({ state: "published", lessonCount: 1 })).toBeNull();
});
it("tells a draft series from a working and an analysed one", () => {
  const row = { id: "a", title: "Єгипет", brief: null, work: null, first: null };
  const work = { plan: false, analyze: true, pending: [], total: 0, done: 0, failed: [], startedAt: "", beatAt: "" };
  expect(seriesItem(row)?.turn).toBe("draft");
  expect(seriesItem({ ...row, work })?.turn).toBe("agents");
  expect(seriesItem({ ...row, brief: {} as never })?.turn).toBe("you");
  expect(seriesItem({ ...row, first: "Серія 1" })).toBeNull();
});
