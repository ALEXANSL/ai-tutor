import { beforeEach, expect, it, vi } from "vitest";
const lessonId = "11111111-1111-4111-8111-111111111111", hwId = "22222222-2222-4222-8222-222222222222", queue = "33333333-3333-4333-8333-333333333333";
const subject = "55555555-5555-4555-8555-555555555555";
const f = vi.hoisted(() => ({ auth: vi.fn(), read: vi.fn(), start: vi.fn(), kick: vi.fn(), revalidate: vi.fn(), save: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: f.auth }));
vi.mock("@/server/voice/service", () => ({ voiceActor: async () => ({ child: { id: "child" } }) }));
vi.mock("@/server/eschool/store", () => ({ readSchoolDoc: f.read, SCHOOL_ENTRY: "eschool.entry" }));
vi.mock("@/server/studio/workflow", () => ({ startStudio: f.start }));
vi.mock("@/server/studio/wake", () => ({ kickStudio: f.kick }));
vi.mock("@/server/studio/prep-queue", () => ({ savePrepQueue: f.save }));
const budget = vi.hoisted(() => ({ left: 300, record: vi.fn() }));
vi.mock("@/server/studio/auto-prep", () => ({ prepBudget: async () => ({ limit: 300, left: budget.left, estimateUsd: 4 }), prepKey: (s: string | null, t: string, l: string) => `${s}:${t || l}`, recordPrepLaunch: budget.record }));
vi.mock("@/server/studio/week-prep", async () => {
  const { schoolSubjectCandidates } = await import("@/lib/eschool-subject-match");
  return {
    entrySubjectId: (entry: { subjectId: string | null; source: { subject: string } }, subjects: { id: string; name: string }[]) => { const m = entry.subjectId ? [] : schoolSubjectCandidates(entry.source.subject, subjects); return entry.subjectId ?? (m.length === 1 ? m[0]!.id : null); },
    subjectBaseTopics: async () => [{ id: "77777777-7777-4777-8777-777777777777", title: "§12. Дроби", pageFrom: null, pageTo: null, href: "/math-course-v2/x" }],
  };
});
vi.mock("next/cache", () => ({ revalidatePath: f.revalidate }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: (table: string) => {
  const q = { eq: () => q, limit: () => q, maybeSingle: async () => ({ data: { grade: 6 } }), returns: async () => ({ data: table === "subjects" ? [{ id: subject, name: "Математика" }] : [] }) };
  return q;
} }) }));
import { queueSchoolWeekAction } from "./school-week";

const source = (kind: "lesson" | "homework") => ({ kind, subject: "Математика", subjectExternalId: 1, lessonDate: "2026-12-01", dueDate: kind === "homework" ? "2026-12-01" : null, topic: kind === "lesson" ? "Дроби" : "", text: kind === "homework" ? "№ 245" : "", attachments: 0, cancelled: false });
beforeEach(() => {
  vi.clearAllMocks(); f.auth.mockResolvedValue({ familyId: "fam" });
  f.read.mockImplementation(async (_f: string, _c: string, id: string) => id === lessonId ? { subjectId: null, topicId: null, lessonHref: null, source: source("lesson") } : id === hwId ? { subjectId: null, source: source("homework") } : null);
  f.start.mockImplementation(async (_f: string, _r: unknown, requestId: string) => `p-${requestId.slice(0, 8)}`);
});

it("launches one autonomous Studio project per lesson with its homework, wishes and the matched subject", async () => {
  const result = await queueSchoolWeekAction({ queueId: queue, budgetUsd: 2, commonWish: "Більше прикладів", items: [{ lessonId, homeworkIds: [hwId], wish: "Через піцу", narratedDeck: true }] });
  expect(result.status).toBe("ok");
  const request = f.start.mock.calls[0]![1];
  // The diary subject is matched by name, so the Studio finds the subject's textbook itself.
  expect(request).toMatchObject({ subjectId: subject, materialId: null, budgetUsd: 2, minutes: 30, narratedDeck: true });
  expect(request.idea).toContain("№ 245"); expect(request.idea).toContain("Через піцу\nБільше прикладів");
  expect(f.kick).toHaveBeenCalledTimes(1);
  expect(f.save).toHaveBeenCalledWith("fam", queue, expect.objectContaining({ budgetUsd: 2, items: [expect.objectContaining({ date: "2026-12-01", projectId: expect.any(String), error: null })] }));
});

it("builds an extended lesson on the chosen existing lesson and refuses a lesson from elsewhere", async () => {
  const topic = "77777777-7777-4777-8777-777777777777";
  const ok = await queueSchoolWeekAction({ queueId: queue, budgetUsd: 2, commonWish: "", items: [{ lessonId, homeworkIds: [], wish: "", narratedDeck: true, base: { topicId: topic, extend: true, predicted: false } }] });
  expect(ok.status === "ok" && ok.results[0]!.status).toBe("ok");
  expect(f.start.mock.calls[0]![1]).toMatchObject({ mode: "extension", topicId: topic, subjectId: subject });
  const bad = await queueSchoolWeekAction({ queueId: queue, budgetUsd: 2, commonWish: "", items: [{ lessonId, homeworkIds: [], wish: "", narratedDeck: true, base: { topicId: "88888888-8888-4888-8888-888888888888", extend: true, predicted: false } }] });
  expect(bad.status === "ok" && bad.results[0]!.status).toBe("error");
});

it("keeps going after a failed item and reuses project ids when the same queue is sent again", async () => {
  const input = { queueId: queue, budgetUsd: 3, commonWish: "", items: [{ lessonId: "44444444-4444-4444-8444-444444444444", homeworkIds: [], wish: "", narratedDeck: true }, { lessonId, homeworkIds: [], wish: "", narratedDeck: false }] };
  const first = await queueSchoolWeekAction(input);
  expect(first.status === "ok" && first.results.map(r => r.status)).toEqual(["error", "ok"]);
  await queueSchoolWeekAction(input);
  expect(f.start.mock.calls[0]![2]).toBe(f.start.mock.calls[1]![2]);
});

it("rejects empty items, a too-small limit and parents without access before spending anything", async () => {
  expect((await queueSchoolWeekAction({ queueId: queue, budgetUsd: 3, commonWish: "", items: [{ lessonId: null, homeworkIds: [], wish: "", narratedDeck: true }] })).status).toBe("error");
  expect((await queueSchoolWeekAction({ queueId: queue, budgetUsd: 0.1, commonWish: "", items: [{ lessonId, homeworkIds: [], wish: "", narratedDeck: true }] })).status).toBe("error");
  f.auth.mockRejectedValue(new Error("parent only"));
  await expect(queueSchoolWeekAction({})).rejects.toThrow("parent only");
  expect(f.start).not.toHaveBeenCalled();
});

it("stops at the monthly limit and records what it started (D-157a)", async () => {
  budget.left = 5;
  const items = [{ lessonId, homeworkIds: [], wish: "", narratedDeck: true }, { lessonId, homeworkIds: [hwId], wish: "", narratedDeck: true }];
  const result = await queueSchoolWeekAction({ queueId: queue, budgetUsd: 2, commonWish: "", items });
  budget.left = 300;
  expect(result.status === "ok" && result.results.map(r => r.status)).toEqual(["ok", "error"]);
  expect(budget.record).toHaveBeenCalledWith("fam", [expect.objectContaining({ key: `${subject}:Дроби` })]);
});
