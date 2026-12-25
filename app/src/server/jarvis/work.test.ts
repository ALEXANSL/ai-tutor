import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/studio/drafts", () => ({ STUDIO_FORM_DRAFT: "d" }));
vi.mock("@/server/scenarios/service", () => ({ SCENARIO_SERIES: "s" }));
vi.mock("./dev", () => ({ listOrders: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn() }));
import { studioDashboard } from "@/lib/studio-dashboard";
import { seriesItem, studioItems } from "./work";

const project = (id: string, state: string, extra = {}) => ({ id, updated_at: "2026-12-12T10:00:00Z", title: id, requestTitle: null, subjectId: null, subjectName: null, state, phase: null, cursor: 0, lessonCount: 1, output: null, publication: null, ...extra });
const deck = (id: string, extra = {}) => ({ id, updated_at: "2026-12-12T10:00:00Z", title: id, subjectId: null, state: "ready", published: false, video: null, ...extra });
it("never asks the parent about what is already published", () => {
  const view = studioDashboard([
    // Handed over to a presentation: this project stays `ready` for good.
    project("handed", "ready", { output: "presentation" }), project("live", "published"), project("review", "ready"), project("plan", "plan_ready", { lessonCount: 6 }), project("going", "generating"),
  ], [deck("shown", { published: "true" }), deck("tube", { youtube: "ready", youtubeVideo: "v" })], new Map());
  const items = studioItems(view);
  expect(items.filter(i => i.turn === "you").map(i => i.key).sort()).toEqual(["plan", "review"]);
  expect(items.filter(i => i.turn === "agents").map(i => i.key)).toEqual(["going"]);
  expect(items.find(i => i.key === "plan")).toMatchObject({ section: "course-studio", href: "/parent/studio/plan?from=%2Fparent" });
});
it("tells a draft series from a working and an analysed one", () => {
  const row = { id: "a", title: "Єгипет", brief: null, work: null, first: null };
  const work = { plan: false, analyze: true, pending: [], total: 0, done: 0, failed: [], startedAt: "", beatAt: "" };
  expect(seriesItem(row)?.turn).toBe("draft");
  expect(seriesItem({ ...row, work })?.turn).toBe("agents");
  expect(seriesItem({ ...row, brief: {} as never })?.turn).toBe("you");
  expect(seriesItem({ ...row, first: "Серія 1" })).toBeNull();
});
