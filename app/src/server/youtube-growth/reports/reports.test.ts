import { beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ catalog: vi.fn(), rows: [] as Record<string, unknown>[], asked: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("../catalog/known", () => ({ recentCatalog: f.catalog }));
vi.mock("../editorial/actions", () => ({ listActions: async () => [] }));
vi.mock("../research/topics", () => ({ listTopics: async () => [] }));
vi.mock("@/server/youtube/settings", () => ({ getYouTubeSettings: async () => null }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => {
  let after = "", ids: unknown[] | null = null, from = "", until = "9";
  const q = { eq: () => q, in: (_: string, v: unknown[]) => { ids = v; return q; }, gte: (_: string, v: string) => { from = v; return q; }, lt: (_: string, v: string) => { until = v; return q; }, gt: (_: string, v: string) => { after = v; return q; }, order: () => q, limit: () => q,
    returns: async () => { f.asked++; return { error: null, data: f.rows.filter(r => String(r.id) > after && (!ids || ids.includes(r.ref_id)) && String(r.created_at) >= from && String(r.created_at) < until).sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(0, 1000) }; } };
  return q;
} }) }));
import { lastFullWeek, type Action, type TopicCard } from "@/lib/youtube-growth/contracts";
import { readVideoCost, readWeekCosts, sumCosts, type Payment } from "./costs";
import { planTasks } from "./digests";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LESSON = id(901), PROJECT = id(902), MODULE = id(903), COURSE = id(904), ADULT = id(905);
const pay = (n: number, amount: number | null, currency = "UAH"): Payment => ({ id: id(n), work: LESSON, part: "voice", currency, amount, at: "2026-12-15T10:00:00.000Z" });
const call = (n: number, ref_id: string, cost_usd: number | string, over = {}) => ({ id: id(n), ref_id, role: "deck.teacher", status: "ok", cost_usd, created_at: "2026-12-15T10:00:00+00:00", ...over });
const work = (kind: string, title: string, lessons?: string[]) => ({ kind, title, lessons });
beforeEach(() => {
  f.asked = 0; f.rows = [];
  f.catalog.mockResolvedValue({ lessons: new Map(), videos: new Map([["TEST0000001", { kind: "kids", jobId: LESSON, title: "Площа" }], ["TEST0000003", { kind: "adult", jobId: MODULE, title: "Модуль" }]]),
    works: new Map([[LESSON, work("kids", "Площа")], [PROJECT, work("kids", "Площа", [LESSON])], [MODULE, work("adult", "Модуль 1")], [COURSE, work("adult", "Курс", [MODULE, id(906)])], [ADULT, work("adult", "Інше")]]) });
});

it("counts a repeated payment once and never takes an unknown price for zero (Q19)", () => {
  const cost = sumCosts([pay(1, 4), pay(1, 4), pay(2, 6), pay(3, null)]);
  expect(cost).toMatchObject({ total: [{ currency: "UAH", amount: 10 }], unknown: 1, from: "2026-12-15", to: "2026-12-15" });
  expect(sumCosts([pay(1, 4), pay(2, 6, "USD")]).total).toEqual([{ currency: "UAH", amount: 4 }, { currency: "USD", amount: 6 }]);
  expect(sumCosts([pay(1, 0.1), pay(2, 0.2)]).total[0]!.amount).toBe(0.3); expect(sumCosts([])).toEqual({ total: [], parts: [], unknown: 0, from: null, to: null });
});
it("adds a lesson's own project, keeps a course's common part apart, and knows only our videos", async () => {
  f.rows = [call(1, LESSON, "1.5"), call(2, LESSON, "0.5", { role: "passive_narration" }), call(3, PROJECT, 1), call(4, LESSON, 0), call(5, LESSON, 0, { status: "error" }), call(6, MODULE, 2), call(7, COURSE, 9), call(8, ADULT, 50)];
  expect(await readVideoCost("F", "kids", "TEST0000001")).toMatchObject({ state: "ok", shared: null, cost: { total: [{ currency: "USD", amount: 3 }], unknown: 1, parts: [{ part: "text", total: [{ amount: 2.5 }] }, { part: "voice", total: [{ amount: 0.5 }] }] } });
  expect(await readVideoCost("F", "adult", "TEST0000003")).toMatchObject({ cost: { total: [{ amount: 2 }] }, shared: { title: "Курс", lessons: 2, cost: { total: [{ amount: 9 }] } } });
  for (const [kind, video] of [["adult", "TEST0000001"], ["kids", "TEST0000009"]] as const) expect(await readVideoCost("F", kind, video)).toEqual({ state: "not_ours" });
});
it("takes the days of YouTube, reads past a thousand rows, and keeps channels apart", async () => {
  const week = { from: "2026-12-14", to: "2026-12-20" };
  f.rows = [...Array.from({ length: 1500 }, (_, i) => call(i + 1, LESSON, 0.01)), call(2001, LESSON, 7, { created_at: "2026-12-14T07:59:00+00:00" }), call(2002, LESSON, 1, { created_at: "2026-12-21T07:59:00+00:00" }), call(2003, LESSON, 7, { created_at: "2026-12-21T08:00:00+00:00" }), call(2004, MODULE, 3), call(2005, PROJECT, 2), call(2006, id(999), 100)];
  const kids = await readWeekCosts("F", "kids", week); expect(f.asked).toBe(2);
  expect(kids.cost.total).toEqual([{ currency: "USD", amount: 18 }]); expect(kids.works.map(w => w.id)).toEqual([LESSON]);
  expect((await readWeekCosts("F", "adult", week)).cost.total[0]!.amount).toBe(3);
});
it("ends a week on Sunday at YouTube, not at home", () => {
  for (const [now, from] of [["2026-12-24T12:00:00Z", "2026-12-14"], ["2026-12-21T07:59:00Z", "2026-12-07"], ["2026-12-21T08:01:00Z", "2026-12-14"], ["2026-12-27T20:00:00Z", "2026-12-14"]] as const) expect(lastFullWeek(new Date(now)).from, now).toBe(from);
});
it("puts at most three things first: those already late, then this week's", () => {
  const plan = { field: "title", check: "x", goal: "views", guard: "averageViewDuration", days: 7, stop: "x" }, a = (n: number, status: string, over = {}) => ({ id: id(n), videoId: "TEST0000001", title: `Р${n}`, status, plan, evidence: null, dueAt: null, updatedAt: "2026-12-01T10:00:00.000Z", ...over }) as unknown as Action;
  const got = planTasks([a(1, "draft"), a(2, "observed", { evidence: { day: "2026-12-10" } }), a(3, "deferred", { dueAt: "2027-02-01" }), a(4, "closed", { updatedAt: "2026-12-16T10:00:00.000Z" }), a(5, "rejected"), a(6, "approved")],
    [{ id: id(7), status: "draft", topic: { title: "Т", owner: "Катя" }, research: { query: "q" }, dueAt: null }, { id: id(8), status: "note", topic: null, research: { query: "q" }, dueAt: null }] as unknown as TopicCard[], { from: "2026-12-14", to: "2026-12-20" });
  expect(got.priorities.map(t => [t.id, t.due])).toEqual([[id(2), "2026-12-17"], [id(1), "2026-12-27"], [id(6), "2026-12-27"]]);
  expect(got.next.map(t => [t.id, t.owner, t.due])).toEqual([[id(7), "Катя", "2026-12-27"], [id(3), "Тато", "2027-02-01"]]); expect(got.decided.map(d => d.id)).toEqual([id(4)]);
});
