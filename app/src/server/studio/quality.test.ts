import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioProject } from "@/lib/studio";
import type { QualityReview } from "@/lib/quality";

const f = vi.hoisted(() => ({ research: vi.fn(), review: vi.fn(), save: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/quality/research", () => ({ researchBrief: f.research }));
vi.mock("@/server/quality/review", () => ({ reviewOutput: f.review }));
vi.mock("./store", () => ({ saveStudioProject: f.save }));
import { runStudioQualityStep } from "./quality";

const on = { research: true, recheck: true, rules: "" };
const plan = { title: "Динозаври", overview: "Курс", objectives: ["знати"], prerequisites: [], limitations: [], lessons: [{ title: "Тріас", goal: "Пояснити", topics: [] }] };
const base = (patch: Partial<StudioProject> = {}) => ({
  request: { title: "Динозаври", idea: "документально, 10–14", lessonCount: 2, minutes: 20, age: 12, grade: 6, budgetUsd: 8, sourceText: "" },
  spentUsd: 0, heldUsd: 0, models: [], sourceNotes: [], subjectName: null, baseTitle: null, plan: null, autonomous: true, ...patch,
}) as unknown as StudioProject;
const review = (patch: Partial<QualityReview> = {}): QualityReview => ({ verdict: "pass", scores: { request: 5, rules: 5, facts: 5, craft: 5 }, issues: [], report: "Добре.", ...patch });
const major = { where: "урок 1", severity: "major" as const, rule: "без загальників", problem: "загально", fix: "конкретні види", source: "" };

beforeEach(() => { vi.resetAllMocks(); f.save.mockResolvedValue({}); });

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
