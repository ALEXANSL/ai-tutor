import { beforeEach, expect, it, vi } from "vitest";
import type { Task } from "@/lib/jarvis-task";
import { createTaskAction, startTaskAction } from "./jarvis-task";

const m = vi.hoisted(() => ({
  guard: vi.fn(), save: vi.fn(), read: vi.fn(), launch: vi.fn(), kick: vi.fn(), create: vi.fn(), series: vi.fn(), queue: vi.fn(), kickSeries: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/books/queries", () => ({ listSubjects: async () => [{ id: "00000000-0000-4000-8000-000000000001", name: "Англійська мова" }] }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => ({ eq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { grade: 6 } }) }) }) }) }) }));
vi.mock("@/server/scenarios/kick", () => ({ kickSeriesWork: m.kickSeries }));
vi.mock("@/server/scenarios/service", () => ({ createSeries: m.create, queueSeriesWork: m.queue, readSeries: m.series }));
vi.mock("@/server/studio/drafts", () => ({ launchStudioFormDraft: m.launch, readStudioFormDraft: m.read, saveStudioFormDraft: m.save }));
vi.mock("@/server/studio/wake", () => ({ kickStudio: m.kick }));

const id = "00000000-0000-4000-8000-0000000000aa";
const task = (over: Partial<Task> = {}): Task => ({ id, kind: "lesson", title: "Дроби", text: "Створи урок про дроби", count: 1, subjectId: null, format: "documentary", minutes: 5, ...over });
beforeEach(() => { vi.resetAllMocks(); m.guard.mockResolvedValue({ familyId: "f" }); });

it("creates a draft in the studio and starts nothing", async () => {
  const r = await createTaskAction(task({ kind: "course", count: 6, subjectId: "00000000-0000-4000-8000-000000000001" }));
  expect(r).toMatchObject({ status: "ok", task: { id, count: 6 } });
  expect(m.save).toHaveBeenCalledWith("f", id, null, expect.objectContaining({ lessonCount: 6, grade: 6, targetLanguage: "en" }));
  expect(m.launch).not.toHaveBeenCalled();
});

it("keeps the id of the request for a series, so a repeat makes no second one", async () => {
  await createTaskAction(task({ kind: "series", count: 5 }));
  expect(m.create).toHaveBeenCalledWith("f", expect.objectContaining({ episodes: 5 }), id);
  expect(m.queue).not.toHaveBeenCalled();
});

it("refuses a foreign subject and a caller without access", async () => {
  expect(await createTaskAction(task({ subjectId: "00000000-0000-4000-8000-000000000009" }))).toMatchObject({ status: "error" });
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(createTaskAction(task())).rejects.toThrow("denied");
  expect(m.save).not.toHaveBeenCalled();
});

it("starts once: a repeated tap opens the work already going", async () => {
  m.read.mockResolvedValueOnce({ revision: 0, projectId: null }).mockResolvedValueOnce({ revision: 1, projectId: "p" });
  m.launch.mockResolvedValue("p");
  expect(await startTaskAction("lesson", id)).toEqual({ status: "ok", href: "/parent/studio/p?from=%2Fparent" });
  expect(await startTaskAction("lesson", id)).toMatchObject({ status: "ok" });
  expect(m.launch).toHaveBeenCalledTimes(1);
  expect(m.kick).toHaveBeenCalledTimes(1);
  m.series.mockResolvedValueOnce({}).mockResolvedValueOnce({ brief: {} });
  await startTaskAction("series", id); await startTaskAction("series", id);
  expect(m.queue).toHaveBeenCalledTimes(1);
});
