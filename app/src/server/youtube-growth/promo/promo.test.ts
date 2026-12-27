import { beforeEach, expect, it, vi } from "vitest";

interface Row { id: string; type: string; status: string; created_at: string; payload: Record<string, unknown>; dedupe_key?: string }
const f = vi.hoisted(() => ({ rows: [] as unknown[], call: vi.fn(), research: vi.fn(), review: vi.fn(), createTopic: vi.fn(), changeTopic: vi.fn(), createAction: vi.fn(), addVariant: vi.fn(), actions: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/router", () => ({ callStructured: f.call, defaultRouterDeps: {} }));
vi.mock("@/server/ai/seeded-route", () => ({ seededRoute: async () => ({ params: {} }) }));
vi.mock("@/server/quality/research", () => ({ researchBrief: f.research }));
vi.mock("@/server/quality/review", () => ({ reviewOutput: f.review, reviewRoute: async (_: string, author: string) => ({ author, params: {} }) }));
vi.mock("@/server/quality/rules", () => ({ ownerRules: async (_: string, kinds: string[]) => `RULES ${kinds}` }));
vi.mock("@/server/jobs/runner", () => ({ registerJobHandler: (type: string, h: unknown) => { (globalThis as unknown as Record<string, unknown>)[type] = h; } }));
vi.mock("../catalog/known", () => ({ recentCatalog: async () => ({ videos: new Map([
  ["TEST0000001", { videoId: "TEST0000001", kind: "kids", type: "lesson", title: "Площа круга", group: "Математика", language: "uk" }],
  ["TEST0000002", { videoId: "TEST0000002", kind: "kids", type: "lesson", title: "Зайняте відео", group: null, language: "uk" }],
  ["TEST0000003", { videoId: "TEST0000003", kind: "adult", type: "course_module", title: "Чужий модуль", group: null, language: "uk" }],
]) }) }));
vi.mock("../editorial/actions", () => ({ channelOf: async () => ({}), listActions: async () => f.actions, createAction: f.createAction, addVariant: f.addVariant }));
vi.mock("../research/topics", () => ({ listTopics: async () => [{ status: "note", topic: null, research: { query: "відкрита тема", note: "ПРИВАТНА НОТАТКА" } }], createTopic: f.createTopic, changeTopic: f.changeTopic }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => {
  const all = f.rows as Row[];
  const query = (patch?: Partial<Row>) => {
    let found = [...all];
    const done = () => { if (patch) for (const r of found) Object.assign(r, structuredClone(patch)); return { data: structuredClone(found), error: null }; };
    const q = { eq: (k: "id" | "type", v: string) => { found = found.filter(r => r[k] === v); return q; }, order: () => { found.reverse(); return q; }, limit: () => q, returns: async () => done(), maybeSingle: async () => ({ data: done().data[0] ?? null, error: null }), then: (ok: (v: unknown) => void) => ok(done()) };
    return q;
  };
  return { select: () => query(), update: (_: string, patch: Partial<Row>) => query(patch), insert: async (_: string, r: Row) => {
    if (all.some(x => x.dedupe_key === r.dedupe_key && ["queued", "running"].includes(x.status))) return { error: { code: "23505" } };
    all.push({ ...structuredClone(r), created_at: "2026-12-27T19:00:00+00:00" }); return { error: null };
  } };
} }));
import { BudgetBlockedError, ProviderError } from "@/server/ai/types";
import type { JobHandler, JobRow } from "@/server/jobs/runner";
import { cleanPlan, type Draft } from "./plan";
import { readPromo, registerPromoJobs, runPromo, startPromo, takePromo } from "./team";

const actor = { familyId: "F", userId: "U" }, FOUND = "https://example.org/forum";
const topic = { title: "Дроби на кухні", query: "дроби простими словами", language: "uk" as const, audience: "5–6 клас", difference: "Приклади з їжею", goal: "Порівняти дроби", check: "Три задачі", why: "Про це питають батьки", source: FOUND };
const video = { videoId: "TEST0000001", field: "title" as const, titles: ["Як знайти площу круга: приклад з піцою"], brief: "", alt: "", why: "Нинішня назва не каже, що буде приклад", check: "Чи частіше відкривають відео" };
const post = { place: "Батьківський чат суботньої школи", why: "Діти повторюють математику", text: "Я тато і роблю уроки для доньки. Ось урок про площу круга.", videoId: "TEST0000001" };
const draft = (over: Partial<Draft> = {}): Draft => ({ summary: "Допомагаємо з математикою.", topics: [topic], videos: [video], posts: [post], ...over });
const brief = { summary: "s", audience: "", format: "", must: [], nice: [], later: [], methods: [], facts: [], corrections: [], doubtful: [], sources: [{ title: "Форум", url: FOUND }], web: true, model: "openai/gpt-5.4", costUsd: 0.2, at: "" };
const review = (verdict: "pass" | "fix") => ({ review: { verdict, scores: { request: 5, rules: 5, facts: 5, craft: 5 }, issues: verdict === "fix" ? [{ where: "Допис", severity: "major", rule: "", problem: "Обіцяє зайве", fix: "Прибрати", source: "" }] : [], report: verdict === "fix" ? "Є зайва обіцянка." : "План чесний." }, model: "anthropic/x", costUsd: 0.2 });
const answer = (result: Draft, costUsd = 0.05) => ({ result, model: { provider: "openai", model: "gpt-5.4" }, costUsd });
const row = () => (f.rows as Row[]).at(-1)!;
const job = (attempts = 1) => ({ ...structuredClone(row()), family_id: "F", attempts, max_attempts: 2 }) as unknown as JobRow;
const step = (left = 240_000) => runPromo(job(), { deadline: Date.now() + left });
async function finish() { for (let i = 0; i < 10; i++) if (!await step()) { row().status = "done"; return (await readPromo("F", "kids")).latest!; } throw new Error("never ends"); }

beforeEach(() => {
  f.rows.length = 0; f.actions = [{ videoId: "TEST0000002", status: "draft" }]; for (const m of [f.call, f.research, f.review, f.createTopic, f.changeTopic, f.createAction, f.addVariant]) m.mockReset();
  f.research.mockResolvedValue(brief); f.call.mockResolvedValue(answer(draft())); f.review.mockResolvedValue(review("pass")); vi.spyOn(console, "error").mockImplementation(() => undefined);
});

it("goes from the button to a checked plan, one saved step at a time", async () => {
  expect((await startPromo(actor, "kids", "більше математики")).latest).toMatchObject({ state: "working", step: "research", spentUsd: 0, plan: null });
  await expect(startPromo(actor, "kids", "")).rejects.toMatchObject({ code: "already_running" });
  await step(); expect(row().payload).toMatchObject({ step: "strategy", spentUsd: 0.2 });
  const run = await finish();
  expect(run).toMatchObject({ state: "ready", check: "passed", report: "План чесний.", plan: { topics: [{ title: topic.title, source: FOUND }], videos: [{ current: "Площа круга" }], posts: [{ videoId: "TEST0000001" }] } });
  expect(run.spentUsd).toBeCloseTo(0.5); expect(run.models.map(m => m.step)).toEqual(["research", "strategy", "editing", "review"]);
  expect(f.research).toHaveBeenCalledTimes(1); expect(f.call.mock.calls.map(c => c[0])).toEqual(["youtube.promo.strategist", "youtube.promo.editor"]);
  expect(f.review.mock.calls[0]![2]).toMatchObject({ author: "openai", params: { web_search: { max_calls: 3 } } });
});
it("shows the models only this channel's titles, and keeps the father's story off the adult channel", async () => {
  await startPromo(actor, "kids", "побажання"); await step(); await step();
  const { system, prompt } = f.call.mock.calls[0]![1], sent = JSON.parse(prompt);
  expect(sent.candidates.map((c: { videoId: string }) => c.videoId)).toEqual(["TEST0000001"]); expect(sent.otherVideos).toEqual(["Зайняте відео"]); expect(sent.openTopics).toEqual(["відкрита тема"]);
  expect(prompt).not.toMatch(/Чужий модуль|ПРИВАТНА|views|impressions|ctr/i); expect(system).toContain("RULES youtube");
  f.rows.length = 0; await startPromo(actor, "adult", ""); await step(); await step();
  expect(f.call.mock.calls[1]![1].system).toContain("RULES adult_course"); expect(f.call.mock.calls[1]![1].system).not.toContain("тато робить уроки");
});
it("fixes what the reviewer found and asks again, and says so when something is left", async () => {
  f.review.mockResolvedValueOnce(review("fix")); await startPromo(actor, "kids", "");
  expect(await finish()).toMatchObject({ check: "passed", remarks: [] });
  expect(JSON.parse(f.call.mock.calls[2]![1].prompt).remarks).toEqual([{ where: "Допис", problem: "Обіцяє зайве", fix: "Прибрати" }]);
  f.rows.length = 0; f.review.mockReset().mockResolvedValue(review("fix")); await startPromo(actor, "kids", "");
  expect(await finish()).toMatchObject({ check: "open", remarks: ["Допис: Обіцяє зайве"] }); expect(f.review).toHaveBeenCalledTimes(2);
});
it("starts no new paid step after a dollar, and never hides that nobody checked", async () => {
  f.research.mockResolvedValue({ ...brief, costUsd: 0.95 }); await startPromo(actor, "kids", "");
  expect(await finish()).toMatchObject({ check: "none", state: "ready", plan: { topics: [{ title: topic.title }] } }); expect(f.call.mock.calls.map(c => c[0])).toEqual(["youtube.promo.strategist"]); expect(f.review).not.toHaveBeenCalled();
  f.rows.length = 0; f.research.mockResolvedValue(brief); f.review.mockRejectedValue(new Error("down")); await startPromo(actor, "kids", "");
  expect(await finish()).toMatchObject({ check: "none", report: "" });
  f.rows.length = 0; f.research.mockResolvedValue({ ...brief, costUsd: 0.5 }); f.review.mockReset().mockResolvedValue(review("fix")); await startPromo(actor, "kids", "");
  expect(await finish()).toMatchObject({ check: "fixed", report: "" }); expect(f.review).toHaveBeenCalledTimes(1);
});
it("stops before the strategist when the research alone cost a dollar, and says why", async () => {
  registerPromoJobs(); const handler = (globalThis as unknown as Record<string, JobHandler>)["youtube.promo.kids"]!;
  f.research.mockResolvedValue({ ...brief, costUsd: 1.1 }); await startPromo(actor, "kids", ""); await step();
  const error = await step().catch((e: unknown) => e); expect(f.call).not.toHaveBeenCalled(); expect(handler.isRetryable!(error)).toBe(false);
  await handler.onGiveUp!(job(), error); row().status = "failed";
  expect((await readPromo("F", "kids")).latest).toMatchObject({ state: "failed", error: "limit", spentUsd: 1.1 });
});
it("pays for nothing again when a finished run is claimed once more", async () => {
  await startPromo(actor, "kids", ""); await finish(); const before = structuredClone(row().payload);
  expect(await runPromo(job(3), { deadline: Date.now() + 240_000 })).toBeUndefined();
  expect(row().payload).toEqual(before); expect(f.review).toHaveBeenCalledTimes(1); expect(f.call).toHaveBeenCalledTimes(2);
});
it("waits when there is no time for a step, and gives up on one that keeps being cut off", async () => {
  await startPromo(actor, "kids", "");
  expect(await step(60_000)).toEqual({ requeue: true, delaySeconds: 15 }); await expect(runPromo(job(3), { deadline: Date.now() + 240_000 })).rejects.toThrow("cut_off");
  expect(f.research).not.toHaveBeenCalled();
});
it("keeps the paid steps and names the reason when it gives up", async () => {
  registerPromoJobs(); const handler = (globalThis as unknown as Record<string, JobHandler>)["youtube.promo.kids"]!;
  await startPromo(actor, "kids", ""); await step();
  for (const [error, reason, again] of [[new BudgetBlockedError("hard_stop", "x"), "budget", false], [new ProviderError("x", "openai", 429, false, "quota"), "money", false], [new Error("x"), "failed", true]] as const) {
    expect(handler.isRetryable!(error)).toBe(again); await handler.onGiveUp!(job(), error); row().status = "failed";
    expect((await readPromo("F", "kids")).latest).toMatchObject({ state: "failed", error: reason, spentUsd: 0.2 });
  }
});
it("keeps an older plan in view while a new one is being made", async () => {
  await startPromo(actor, "kids", ""); const old = await finish(); await startPromo(actor, "kids", "");
  expect(await readPromo("F", "kids")).toMatchObject({ latest: { state: "working" }, previous: { id: old.id } });
});
it("moves a proposal once, as a draft", async () => {
  await startPromo(actor, "kids", ""); const { id } = await finish();
  f.createTopic.mockResolvedValue({ id: "T", status: "note", topic: null, version: 1 }); f.createAction.mockResolvedValue({ id: "A", status: "draft", version: 1, variants: [] }); f.addVariant.mockResolvedValue({ id: "A", status: "draft", version: 2, variants: [{ slot: 1 }] });
  await takePromo(actor, "kids", { run: id, item: "topic", index: 0 });
  expect(f.changeTopic.mock.calls[0]).toMatchObject([actor, "kids", "T", { version: 1, to: "draft", topic: { title: topic.title, owner: "Тато" } }]);
  expect((await takePromo(actor, "kids", { run: id, item: "video", index: 0 })).latest!.taken).toEqual(["topic:0", "video:0"]);
  expect(f.createAction.mock.calls[0]![2]).toMatchObject({ videoId: "TEST0000001", plan: { field: "title", goal: "impressionsCtr", guard: "averageViewDuration", days: 28 } }); expect(f.addVariant).toHaveBeenCalledTimes(1);
  await takePromo(actor, "kids", { run: id, item: "topic", index: 0 }); expect(f.createTopic.mock.calls[0]![2].key).toBe(f.createTopic.mock.calls[1]![2].key);
  await expect(takePromo(actor, "kids", { run: id, item: "topic", index: 2 })).rejects.toMatchObject({ code: "not_found" }); await expect(takePromo(actor, "adult", { run: id, item: "topic", index: 0 })).rejects.toMatchObject({ code: "not_found" });
});
it("drops invented addresses, other people's videos and unsafe words", () => {
  const known = { kind: "kids" as const, candidates: new Map([["TEST0000001", "Площа круга"]]), videos: new Map([["TEST0000001", "Площа круга"]]), sources: [{ url: FOUND }] };
  const { plan, dropped } = cleanPlan(draft({
    topics: [{ ...topic, source: "https://made-up.example/" }, { ...topic, title: "Урок 5. Дроби за програмою НУШ" }],
    videos: [{ ...video, videoId: "AAAAAAAAAAA" }, { ...video, titles: ["Площа круга", "ПЛОЩА\u003cb\u003e"] }, { ...video, field: "thumbnail", brief: "Велика піца", alt: "Піца" }],
    posts: [{ ...post, text: "Дивіться на https://evil.example/x" }, { ...post, videoId: "AAAAAAAAAAA" }],
  }), known);
  expect(plan.topics).toMatchObject([{ title: topic.title, source: null }]); expect(plan.videos).toMatchObject([{ field: "thumbnail", titles: [], brief: "Велика піца" }]); expect(plan.posts).toMatchObject([{ videoId: null }]);
  expect(dropped).toHaveLength(6);
});
