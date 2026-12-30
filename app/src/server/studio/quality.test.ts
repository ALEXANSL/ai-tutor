import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioProject } from "@/lib/studio";
import type { QualityReview } from "@/lib/quality";

const f = vi.hoisted(() => ({ research: vi.fn(), review: vi.fn(), save: vi.fn(), notes: vi.fn(), drop: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/quality/research", () => ({ researchBrief: f.research }));
vi.mock("@/server/quality/review", () => ({ reviewOutput: f.review }));
vi.mock("./store", () => ({ saveStudioProject: f.save }));
vi.mock("./plan-notes", async original => ({ ...await original<typeof import("./plan-notes")>(), readPlanNotes: f.notes, removePlanNotes: f.drop }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn() }));
import { planRevision, reviseByWaitingNotes, runStudioQualityStep } from "./quality";

const on = { research: true, recheck: true, rules: "" };
const plan = { title: "Динозаври", overview: "Курс", objectives: ["знати"], prerequisites: [], limitations: [], lessons: [{ title: "Тріас", goal: "Пояснити", topics: [] }] };
const base = (patch: Partial<StudioProject> = {}) => ({
  request: { title: "Динозаври", idea: "документально, 10–14", lessonCount: 2, minutes: 20, age: 12, grade: 6, budgetUsd: 8, sourceText: "" },
  spentUsd: 0, heldUsd: 0, models: [], sourceNotes: [], subjectName: null, baseTitle: null, plan: null, autonomous: true, ...patch,
}) as unknown as StudioProject;
const review = (patch: Partial<QualityReview> = {}): QualityReview => ({ verdict: "pass", scores: { request: 5, rules: 5, facts: 5, craft: 5 }, issues: [], report: "Добре.", ...patch });
const major = { where: "урок 1", severity: "major" as const, rule: "без загальників", problem: "загально", fix: "конкретні види", source: "" };

beforeEach(() => { vi.resetAllMocks(); f.notes.mockResolvedValue([]); f.drop.mockResolvedValue(true); f.save.mockImplementation(async (_f: string, _i: string, project: object, patch: object) => ({ ...project, ...patch })); });

describe("Майстерня: research and plan review (D-175)", () => {
  it("does nothing when research is switched off", async () => {
    expect(await runStudioQualityStep("fam", "id", base(), { ...on, research: false })).toBeNull();
    expect(f.research).not.toHaveBeenCalled();
  });
  it("researches once before the plan and books the cost", async () => {
    f.research.mockResolvedValue({ summary: "s", model: "openai/gpt-5.4", costUsd: 0.25 });
    expect(await runStudioQualityStep("fam", "id", base(), on)).toEqual({ requeue: true });
    expect(f.research.mock.calls[0]![1]).toMatchObject({ kind: "course", notes: "документально, 10–14" });
    expect(f.save.mock.calls[0]![3]).toMatchObject({ spentUsd: 0.25, research: { summary: "s" } });
    expect(await runStudioQualityStep("fam", "id", base({ research: { skipped: "error" } }), on)).toBeNull();
  });
  it("goes on without research when it fails", async () => {
    f.research.mockRejectedValue(new Error("down"));
    await runStudioQualityStep("fam", "id", base(), on);
    expect(f.save.mock.calls[0]![3]).toMatchObject({ research: { skipped: "error" } });
  });
  it("re-plans once with the reviewer's fixes, then goes on and shows Alex what is left", async () => {
    f.review.mockResolvedValue({ review: review({ verdict: "fix", issues: [major] }), model: "anthropic/claude-opus-5-5", costUsd: 0.1 });
    await runStudioQualityStep("fam", "id", base({ plan, planReviewDue: true }), on);
    expect(f.review.mock.calls[0]![1].notes).toContain("загальники");
    expect(f.save.mock.calls[0]![3]).toMatchObject({ plan: null, planFixes: "урок 1: загально → конкретні види", state: "planning", planReviewDue: false });
    f.review.mockResolvedValue({ review: review({ verdict: "fix", issues: [{ ...major, severity: "critical" }] }), model: "m", costUsd: 0.1 });
    await runStudioQualityStep("fam", "id", base({ plan, planReviewDue: true, planReview: [{ round: 1 } as never] }), on);
    expect(f.save.mock.calls[1]![3]).toMatchObject({ state: "generating", phase: "author", cursor: 0 });
    expect(f.save.mock.calls[1]![3].planReview[1]).toMatchObject({ round: 2, forAlex: [{ severity: "critical" }] });
  });
  it("a passed or failed review never stops the course", async () => {
    f.review.mockResolvedValue({ review: review(), model: "m", costUsd: 0.1 });
    await runStudioQualityStep("fam", "id", base({ plan, planReviewDue: true, autonomous: false }), on);
    expect(f.save.mock.calls[0]![3]).toMatchObject({ state: "plan_ready", planReviewDue: false });
    f.review.mockRejectedValue(new Error("down"));
    await runStudioQualityStep("fam", "id", base({ plan, planReviewDue: true }), on);
    expect(f.save.mock.calls[1]![3]).toMatchObject({ state: "generating", planReviewDue: false });
  });
});

describe("Курс: the team works until the plan is clean (D-264)", () => {
  const course = (patch: Partial<StudioProject> = {}, request: object = {}) => {
    const project = base({ plan: plan as never, planReviewDue: true, autonomous: false, ...patch });
    return { ...project, request: { ...project.request, mode: "course", output: "presentation", audience: "adult", sourceText: "Запит 2. Чесні тексти", ...request } } as StudioProject;
  };
  const round = (n: number) => ({ round: n, verdict: "fix" as const, scores: review().scores, report: "", issues: 1, forAlex: [], model: "m" });
  const saved = (call = 0) => f.save.mock.calls[call]![3];

  it("gives the reviewer the author's material and the previous remarks", async () => {
    f.review.mockResolvedValue({ review: review(), model: "m", costUsd: 0.1 });
    await runStudioQualityStep("fam", "id", course({ planReview: [round(1)], planFixes: "урок 1: загально", planNotes: ["Додай майстерню"] }), on);
    const asked = f.review.mock.calls[0]![1];
    expect(asked).toMatchObject({ kind: "adult_course", material: "Запит 2. Чесні тексти" });
    expect(asked.notes).toContain("урок 1: загально");
    expect(asked.notes).toContain("Додай майстерню");
    expect(saved()).toMatchObject({ state: "plan_ready" });
  });
  it("keeps fixing the same plan through the fourth round and stops at the fifth with the remarks open", async () => {
    f.review.mockResolvedValue({ review: review({ verdict: "fix", issues: [major] }), model: "m", costUsd: 0.1 });
    await runStudioQualityStep("fam", "id", course({ planReview: [1, 2, 3].map(round) }), on);
    expect(saved()).toMatchObject({ plan: null, planPrevious: plan, state: "planning" });
    await runStudioQualityStep("fam", "id", course({ planReview: [1, 2, 3, 4].map(round) }), on);
    expect(saved(1)).toMatchObject({ state: "plan_ready" });
    expect(saved(1).planReview[4]).toMatchObject({ round: 5, verdict: "fix", forAlex: [{ where: "урок 1" }] });
  });
  it("does not start another round the course budget cannot pay for", async () => {
    f.review.mockResolvedValue({ review: review({ verdict: "fix", issues: [major] }), model: "m", costUsd: 0.1 });
    await runStudioQualityStep("fam", "id", course({ spentUsd: 7.35 }), on);
    expect(saved()).toMatchObject({ state: "plan_ready" });
  });
  it("tries the review again before giving up on it", async () => {
    f.review.mockRejectedValue(new Error("down"));
    expect(await runStudioQualityStep("fam", "id", course(), on)).toEqual({ requeue: true, delaySeconds: 60 });
    expect(saved()).toEqual({ planReviewErrors: 1 });
  });
  it("saves a waiting remark in the project before removing it from the queue", async () => {
    f.review.mockResolvedValue({ review: review(), model: "m", costUsd: 0.1 });
    f.notes.mockResolvedValueOnce([{ id: "n1", text: "Більше прикладів" }]);
    await runStudioQualityStep("fam", "id", course(), on);
    expect(saved()).toMatchObject({ planNotes: ["Більше прикладів"], plan: null, planPrevious: plan, planReviewDue: false, state: "planning" });
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.review).not.toHaveBeenCalled();
    expect(f.save.mock.invocationCallOrder[0]!).toBeLessThan(f.drop.mock.invocationCallOrder[0]!);
  });
  it("does not lose a remark to a finished plan when the budget has no room for a review", async () => {
    f.notes.mockResolvedValueOnce([{ id: "n1", text: "Більше прикладів" }]);
    await runStudioQualityStep("fam", "id", course({ spentUsd: 7.9 }), on);
    expect(saved()).toMatchObject({ plan: null, planPrevious: plan, state: "planning", planNotes: ["Більше прикладів"] });
  });
  it("takes a remark before the planner call too, and leaves the call to the next step", async () => {
    f.notes.mockResolvedValueOnce([{ id: "n1", text: "Більше прикладів" }]);
    expect(await runStudioQualityStep("fam", "id", course({ plan: null, planReviewDue: false, research: { skipped: "error" } }), on)).toEqual({ requeue: true });
    expect(saved()).toEqual({ planNotes: ["Більше прикладів"] });
    expect(await runStudioQualityStep("fam", "id", course({ plan: null, planReviewDue: false, research: { skipped: "error" } }), on)).toBeNull();
  });
  it("revisits earlier batches when a remark arrives before a multi-batch plan is complete (even with review off)", async () => {
    const note = { id: "n1", text: "Додай приклади також до першого модуля" };
    f.notes.mockResolvedValueOnce([note]);
    const partial = course({ planReviewDue: false, research: { skipped: "error" }, state: "planning", planReview: [round(1), round(2)], planRoundsFrom: 0 });
    expect(await runStudioQualityStep("fam", "id", partial, { ...on, research: false })).toEqual({ requeue: true });
    expect(saved()).toMatchObject({ plan: null, planPrevious: plan, planNotes: [note.text], state: "planning", phase: "plan", cursor: 0, planRoundsFrom: 2 });
    expect(f.review).not.toHaveBeenCalled();
    expect(f.research).not.toHaveBeenCalled();
    expect(f.save.mock.invocationCallOrder[0]!).toBeLessThan(f.drop.mock.invocationCallOrder[0]!);
  });
  it("retains unrevised modules and existing reviewer fixes when a new remark arrives mid-revision", async () => {
    const previous = { ...plan, lessons: [...plan.lessons, { title: "Юра", goal: "Порівняти", topics: [] }] };
    const updatedFirst = { ...plan, lessons: [{ ...plan.lessons[0]!, title: "Оновлений тріас" }] };
    const pending = course({ plan: updatedFirst as never, planPrevious: previous as never, planFixes: "Існуючі виправлення",
      planReviewDue: false, research: { skipped: "error" }, state: "planning", planNotes: ["Перше зауваження"] });
    f.notes.mockResolvedValueOnce([{ id: "n2", text: "Друге зауваження" }]);
    await runStudioQualityStep("fam", "id", pending, on);
    expect(await f.save.mock.results[0]!.value).toMatchObject({ plan: null, planPrevious: { ...updatedFirst, lessons: [...updatedFirst.lessons, previous.lessons[1]] },
      planFixes: "Існуючі виправлення", planNotes: ["Перше зауваження", "Друге зауваження"], state: "planning" });
    expect(f.review).not.toHaveBeenCalled();
  });
  it("stops on queue cleanup failure after saving the note, then retries without duplicating the partial plan", async () => {
    const note = { id: "n1", text: "Додай практику в перший модуль" };
    const partial = course({ planReviewDue: false, research: { skipped: "error" }, state: "planning" });
    f.notes.mockResolvedValueOnce([note]).mockResolvedValueOnce([note]).mockResolvedValueOnce([]);
    f.drop.mockResolvedValueOnce(false);
    await expect(runStudioQualityStep("fam", "id", partial, on)).rejects.toThrow("STUDIO-PLAN-NOTES-CLEANUP");
    const checkpoint: StudioProject = await f.save.mock.results[0]!.value;
    expect(checkpoint).toMatchObject({ state: "planning", plan: null, planPrevious: plan, planNotes: [note.text] });
    expect(f.save.mock.invocationCallOrder[0]!).toBeLessThan(f.drop.mock.invocationCallOrder[0]!);
    expect(await runStudioQualityStep("fam", "id", checkpoint, on)).toEqual({ requeue: true });
    const recovered: StudioProject = await f.save.mock.results[1]!.value;
    expect(recovered).toMatchObject({ state: "planning", plan: null, planPrevious: plan, planNotes: [note.text] });
    expect(await runStudioQualityStep("fam", "id", recovered, on)).toBeNull();
    expect(f.drop).toHaveBeenCalledTimes(2);
    expect(f.research).not.toHaveBeenCalled();
    expect(f.review).not.toHaveBeenCalled();
  });
  it("stops rather than requeueing forever when cleanup of a late remark fails after the plan is ready", async () => {
    const note = { id: "n1", text: "Почни з результату" };
    f.notes.mockResolvedValueOnce([note]);
    f.drop.mockResolvedValueOnce(false);
    await expect(reviseByWaitingNotes("fam", "id", course({ state: "plan_ready", planReviewDue: false }))).rejects.toThrow("STUDIO-PLAN-NOTES-CLEANUP");
    expect(saved()).toMatchObject({ state: "planning", plan: null, planPrevious: plan, planNotes: [note.text] });
    expect(f.save.mock.invocationCallOrder[0]!).toBeLessThan(f.drop.mock.invocationCallOrder[0]!);
  });
  it("sends a clean plan back when a remark came during the review", async () => {
    f.review.mockResolvedValue({ review: review(), model: "m", costUsd: 0.1 });
    f.notes.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "n1", text: "Почни з результату" }]);
    await runStudioQualityStep("fam", "id", course(), on);
    expect(saved(0)).toMatchObject({ state: "plan_ready" });
    expect(saved(1)).toMatchObject({ state: "planning", plan: null, planPrevious: plan, planNotes: ["Почни з результату"], planRoundsFrom: 1 });
  });
  it("a rework by the parent starts a fresh count of rounds and needs a reason", () => {
    const open = { ...round(2), forAlex: [major] };
    expect(planRevision(course({ planReview: [round(1), open] }), "")).toMatchObject({ planFixes: "урок 1: загально → конкретні види", planRoundsFrom: 2, state: "planning", phase: "plan" });
    expect(() => planRevision(course({ planReview: [{ ...round(1), verdict: "pass" }] }), " ")).toThrow("Напиши");
  });
});
