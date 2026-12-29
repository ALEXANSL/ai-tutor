import { beforeEach, expect, it, vi } from "vitest";

interface Row { id: string; type: string; status: string; created_at: string; payload: Record<string, unknown>; dedupe_key?: string }
const f = vi.hoisted(() => ({ rows: [] as unknown[], calls: [] as { id: string; ref_id: string; cost_usd: string; status?: string }[], courses: [] as unknown[], drafts: [] as unknown[], call: vi.fn(), research: vi.fn(), review: vi.fn(), readDraft: vi.fn(), saveDraft: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/router", () => ({ callStructured: f.call, defaultRouterDeps: {} }));
vi.mock("@/server/ai/seeded-route", () => ({ seededRoute: async () => ({ params: {} }) }));
vi.mock("@/server/quality/research", () => ({ researchBrief: f.research }));
vi.mock("@/server/quality/review", () => ({ reviewOutput: f.review, reviewRoute: async (_: string, author: string) => ({ author, params: {} }) }));
vi.mock("@/server/quality/rules", () => ({ ownerRules: async (_: string, kinds: string[]) => `RULES ${kinds}` }));
vi.mock("@/server/jobs/runner", () => ({ registerJobHandler: vi.fn() }));
vi.mock("@/server/decks/lesson-deck", () => ({ studioDeckId: (_: string, course: string, i: number) => `${course}-${i}` }));
vi.mock("@/server/studio/courses", () => ({ listStudioCourses: async () => f.courses }));
vi.mock("@/server/studio/drafts", () => ({ listStudioFormDrafts: async () => f.drafts, readStudioFormDraft: f.readDraft, saveStudioFormDraft: f.saveDraft }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => {
  const query = (table: string, patch?: Partial<Row>) => {
    let found = (table === "ai_calls" ? [...f.calls] : [...f.rows]) as unknown as Record<string, unknown>[], max = Infinity;
    const done = () => { if (patch) for (const r of found) Object.assign(r, structuredClone(patch)); return { data: structuredClone(found.slice(0, max)), error: null }; };
    const q = {
      eq: (k: string, v: string) => { if (k !== "ref_table") found = found.filter(r => r[k] === v); return q; }, in: (k: string, v: string[]) => { found = found.filter(r => v.includes(r[k] as string)); return q; }, gt: (k: string, v: string) => { found = found.filter(r => (r[k] as string) > v); return q; },
      order: (k: string) => { if (k === "id") found.sort((a, b) => (a.id as string).localeCompare(b.id as string)); else found.reverse(); return q; }, limit: (n: number) => { max = n; return q; },
      returns: async () => done(), maybeSingle: async () => ({ data: done().data[0] ?? null, error: null }), then: (ok: (v: unknown) => void) => ok(done()),
    };
    return q;
  };
  return { select: (table: string) => query(table), update: (table: string, patch: Partial<Row>) => query(table, patch), insert: async (_: string, r: Row) => {
    if ((f.rows as Row[]).some(x => x.dedupe_key === r.dedupe_key && x.status === "queued")) return { error: { code: "23505" } };
    f.rows.push({ ...structuredClone(r), created_at: "2026-12-29T13:00:00+00:00" }); return { error: null };
  } };
} }));
import type { JobRow } from "@/server/jobs/runner";
import { courseUsd } from "@/lib/youtube-growth/contracts";
import { draftCourse } from "./course-draft";
import { cleanChoice, readCourses, runCourses, sameCourse, startCourses, type ChoiceDraft } from "./courses";

const actor = { familyId: "F", userId: "U" }, FOUND = "https://example.org/report";
const site = { title: "Власний сайт за вечір", skill: "Зробити сайт словами", audience: "Майстер без сайту", outcome: "Сайт за посиланням", example: "Ремонт велосипедів", tool: "Claude Free", modules: ["Перша версія: опише справу", "Тексти: замінить вигадане", "Вигляд: поправить кольори", "Зв’язок: додасть дзвінок", "Публікація: відкриє всім"], gap: "Наш курс дає лише загальне", why: "Попит зростає", order: "Результат видно одразу", risk: "Кнопки зміняться", source: FOUND };
const team = { ...site, title: "Команда ШІ-помічників для проєкту", modules: site.modules.slice(0, 4), source: "https://made-up.example/" };
const choice = (courses = [site, team], summary = "Спершу сайт."): ChoiceDraft => ({ summary, courses });
const brief = { summary: "s", audience: "", format: "", must: [], nice: [], later: [], methods: [], facts: [], corrections: [], doubtful: [], sources: [{ title: "Звіт", url: FOUND }], web: true, model: "openai/gpt-5.4", costUsd: 0.2, at: "" };
const review = (verdict: "pass" | "fix") => ({ review: { verdict, scores: { request: 5, rules: 5, facts: 5, craft: 5 }, issues: verdict === "fix" ? [{ where: "Курс 2", severity: "major", rule: "", problem: "Не безкоштовно", fix: "Уточнити", source: "" }] : [], report: "Порівняння чесне." }, model: "anthropic/x", costUsd: 0.2 });
const answer = (result: ChoiceDraft) => ({ result, model: { provider: "openai", model: "gpt-5.4" }, costUsd: 0.05 });
const row = () => (f.rows as Row[]).at(-1)!;
async function finish() {
  for (let i = 0; i < 10; i++) if (!await runCourses({ ...structuredClone(row()), family_id: "F", attempts: 1, max_attempts: 2 } as unknown as JobRow, { deadline: Date.now() + 240_000 })) { row().status = "done"; return (await readCourses("F")).latest!; }
  throw new Error("never ends");
}
const course = (id: string, over = {}) => ({ id, title: "ChatGPT для повсякденного життя", audience: "adult", language: "uk", archived: false, modules: true, lessons: ["Перший запит", "Уточнення"], moduleCounts: { ready: 2 }, ...over });

beforeEach(() => {
  f.rows.length = 0; f.drafts = []; f.courses = [course("A"), course("EN", { language: "en", title: "First steps" }), course("KID", { audience: "child", title: "Дитячий курс" })];
  f.calls = [{ id: "1", ref_id: "A", cost_usd: "1" }, { id: "2", ref_id: "A-0", cost_usd: "5" }, { id: "3", ref_id: "A-1", cost_usd: "5.5" }, { id: "4", ref_id: "EN-0", cost_usd: "90" }];
  for (const m of [f.call, f.research, f.review, f.readDraft, f.saveDraft]) m.mockReset();
  f.research.mockResolvedValue(brief); f.call.mockResolvedValue(answer(choice())); f.review.mockResolvedValue(review("pass")); f.readDraft.mockResolvedValue(null); vi.spyOn(console, "error").mockImplementation(() => undefined);
});

it("goes from the button to a checked comparison with a price from our own journal", async () => {
  expect((await startCourses(actor, "для бізнесу")).latest).toMatchObject({ state: "working", step: "research", plan: null });
  await expect(startCourses(actor, "")).rejects.toMatchObject({ code: "already_running" });
  const run = await finish();
  expect(run).toMatchObject({ state: "ready", check: "passed", price: { moduleUsd: 5.75, modules: 2 }, plan: { summary: "Спершу сайт.", ideas: [{ title: site.title, source: FOUND }, { title: team.title, source: null }] } });
  expect(courseUsd(run.price!, 5)).toBe(29); expect(run.models.map(m => m.step)).toEqual(["research", "strategy", "review"]); expect(run.spentUsd).toBeCloseTo(0.45);
});
it("shows the models our adult courses, open drafts and no money", async () => {
  f.drafts = [{ values: { title: "Бот для кав’ярні", audience: "adult" }, projectId: null }, { values: { title: "Уже запущений", audience: "adult" }, projectId: "P" }];
  await startCourses(actor, "для бізнесу"); await finish();
  const { system, prompt } = f.call.mock.calls[0]![1], sent = JSON.parse(prompt);
  expect(sent.ourCourses.map((c: { title: string }) => c.title)).toEqual(["ChatGPT для повсякденного життя", "First steps"]); expect(sent.drafts).toEqual(["Бот для кав’ярні"]);
  expect(prompt).not.toMatch(/Дитячий курс|5\.75|Usd|views|impressions/); expect(system).toContain("RULES adult_course"); expect(f.call.mock.calls[0]![0]).toBe("youtube.promo.product");
});
it("counts every page of the journal, and says when nothing is measured yet", async () => {
  f.calls = Array.from({ length: 1500 }, (_, i) => ({ id: String(i).padStart(5, "0"), ref_id: "A-0", cost_usd: "0.01" })); await startCourses(actor, ""); expect((await finish()).price).toEqual({ moduleUsd: 7.5, modules: 2 });
  f.rows.length = 0; f.courses = [course("A", { moduleCounts: { ready: 1 } })]; await startCourses(actor, ""); expect((await finish()).price).toEqual({ moduleUsd: 5, modules: 0 });
});
it("leaves out a course with a call of unknown price, but not one with a failed call", async () => {
  f.courses.push(course("B", { title: "Інший" })); f.calls.push({ id: "5", ref_id: "B-0", cost_usd: "2" }, { id: "6", ref_id: "B-1", cost_usd: "0", status: "ok" }, { id: "7", ref_id: "A-1", cost_usd: "0", status: "error" });
  await startCourses(actor, ""); expect((await finish()).price).toEqual({ moduleUsd: 5.75, modules: 2 });
});
it("sends remarks back with the old comparison, and reads the corrected one again", async () => {
  f.review.mockResolvedValueOnce(review("fix")); await startCourses(actor, "");
  expect(await finish()).toMatchObject({ check: "passed", remarks: [] });
  const sent = JSON.parse(f.call.mock.calls[1]![1].prompt); expect(sent.remarks).toEqual([{ where: "Курс 2", problem: "Не безкоштовно", fix: "Уточнити" }]); expect(sent.previous.courses).toHaveLength(2);
});
it("stops at a dollar and keeps what is paid for", async () => {
  f.research.mockResolvedValue({ ...brief, costUsd: 0.96 }); await startCourses(actor, "");
  expect(await finish()).toMatchObject({ check: "none", plan: { ideas: [{}, {}] } }); expect(f.review).not.toHaveBeenCalled();
  f.rows.length = 0; f.research.mockResolvedValue(brief); f.review.mockResolvedValueOnce(review("fix")); f.call.mockReset().mockResolvedValueOnce(answer(choice())).mockRejectedValue(new Error("down")); await startCourses(actor, "");
  expect(await finish()).toMatchObject({ check: "open", remarks: ["Курс 2: Не безкоштовно"], plan: { ideas: [{}, {}] } });
});
it("drops repeats, wrong sizes and unsafe words, and says why", () => {
  const { plan, dropped } = cleanChoice(choice([{ ...site, title: "ChatGPT у повсякденному житті" }, site, { ...site, title: "Свій власний сайт за один вечір" }, { ...team, modules: ["Один"] }, { ...team, title: "ChatGPT <b>" }]), { titles: ["ChatGPT для повсякденного життя"], sources: [{ url: FOUND }] });
  expect(plan.ideas.map(i => i.title)).toEqual([site.title]); expect(dropped).toHaveLength(4); expect(dropped[0]).toContain("повторює наш курс"); expect(dropped[2]).toContain("модулів 1");
});
it("does not take a new skill in the same tool for a repeat", () => {
  expect(sameCourse("ChatGPT для повсякденного життя: від першого запиту до впевненої роботи", "Місяць контенту з ChatGPT")).toBe(false); expect(sameCourse("ChatGPT", "Місяць контенту з ChatGPT для бізнесу")).toBe(false); expect(sameCourse("Для вас", "Для нас")).toBe(false);
  expect(sameCourse("Контент для малого бізнесу з ChatGPT", "Сайт для малого бізнесу з ChatGPT")).toBe(false); expect(sameCourse("ChatGPT для бізнесу", "Контент для бізнесу з ChatGPT")).toBe(false);
  expect(sameCourse("Сайт для малого бізнесу", "Сайт для бізнесу з Claude")).toBe(true); expect(sameCourse("ChatGPT для новачків", "Для новачків: ChatGPT")).toBe(true);
});
it("opens one filled-in draft for one idea and never overwrites the parent's changes", async () => {
  await startCourses(actor, ""); const { id } = await finish(), { href } = await draftCourse(actor, { run: id, index: 1 });
  const [, draft, revision, values] = f.saveDraft.mock.calls[0]!; expect(revision).toBeNull(); expect(href).toContain(`draft=${draft}`);
  expect(values).toMatchObject({ title: team.title, audience: "adult", lessonCount: 4, minutes: 20, output: "presentation", alsoEnglish: false, subjectId: null }); expect(values.idea).toContain("4. Зв’язок: додасть дзвінок");
  expect((await readCourses("F")).latest!.taken).toEqual(["course:1"]);
  f.readDraft.mockResolvedValue({ id: draft }); expect((await draftCourse(actor, { run: id, index: 1 })).href).toBe(href); expect(f.saveDraft).toHaveBeenCalledTimes(1);
  await expect(draftCourse(actor, { run: id, index: 4 })).rejects.toMatchObject({ code: "not_found" });
});
