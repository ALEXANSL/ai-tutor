import { beforeEach, expect, it, vi } from "vitest";
import { studioProjectFixture } from "@/server/studio/__fixtures__/project";
import type { StudioProject } from "@/lib/studio";

type Row = Record<string, unknown> & { id: string };
const db: Record<string, Row[]> = {};
const projects = new Map<string, StudioProject>();

/** A tiny PostgREST-like fake: eq on columns and payload->>field, in, like, limit, update. */
function query(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let patch: Record<string, unknown> | null = null;
  const value = (row: Row, column: string) => {
    const path = /^payload->(?:(\w+)->)?>(\w+)$/.exec(column);
    if (!path) return row[column];
    const base = path[1] ? (row.payload as Record<string, Record<string, unknown>>)?.[path[1]] : row.payload as Record<string, unknown>;
    return String(base?.[path[2]!] ?? "");
  };
  const run = () => {
    const rows = (db[table] ?? []).filter(row => filters.every(f => f(row)));
    if (patch) for (const row of rows) Object.assign(row, patch);
    return { data: rows.map(row => ({ ...row })), error: null };
  };
  const builder: Record<string, unknown> = {
    eq: (column: string, v: unknown) => { filters.push(row => value(row, column) === v); return builder; },
    in: (column: string, list: unknown[]) => { filters.push(row => list.includes(value(row, column))); return builder; },
    like: (column: string, pattern: string) => { const re = new RegExp(`^${pattern.replaceAll("_", ".").replaceAll("%", ".*")}$`); filters.push(row => re.test(String(row[column]))); return builder; },
    limit: () => builder,
    maybeSingle: () => Promise.resolve({ data: run().data[0] ?? null, error: null }),
    returns: () => builder,
    then: (resolve: (v: unknown) => unknown) => resolve(run()),
  };
  return { builder, setPatch: (p: Record<string, unknown>) => { patch = p; } };
}
vi.mock("@/server/db/family-scope", () => ({
  forFamily: () => ({
    select: (table: string) => query(table).builder,
    update: (table: string, values: Record<string, unknown>) => { const q = query(table); q.setPatch(values); return q.builder; },
  }),
}));
vi.mock("@/server/decks/lesson-deck", () => ({ studioDeckId: (_f: string, projectId: string, index: number) => `deck:${projectId}:${index}` }));
vi.mock("@/server/studio/store", () => ({
  STUDIO_PROJECT: "studio.project",
  readStudioProject: async (_f: string, id: string) => projects.get(id) ?? null,
  saveStudioProject: async (_f: string, id: string, previous: StudioProject, changes: Partial<StudioProject>) => {
    const next = { ...previous, ...changes }; projects.set(id, next);
    const row = db.jobs!.find(r => r.id === id); if (row) row.payload = next;
    return next;
  },
}));
vi.mock("@/server/studio/course", () => ({ ensureSharedLessonsCourse: async () => { if (db.subjects!.some(s => s.id === "shared")) return "shared"; db.subjects!.push({ id: "shared", code: "studio_single_lessons", kind: "course", name_uk: "Цікаві уроки", active: false }); return "shared"; } }));
vi.mock("@/server/decks/store", () => ({
  DECK_TYPE: "presentation.deck",
  updateDeck: async (_f: string, id: string, deck: Record<string, unknown>, patch: Record<string, unknown>) => { const row = db.jobs!.find(r => r.id === id)!; row.payload = { ...deck, ...patch }; },
}));
vi.mock("@/server/videos/subject-videos", () => ({ SUBJECT_VIDEO_TYPE: "video.subject", TOPIC_VIDEO_TYPE: "video.topic" }));

const { tidyChildContent } = await import("./tidy");
const P1 = "11111111-1111-4111-8111-111111111111", P2 = "22222222-2222-4222-8222-222222222222", P3 = "33333333-3333-4333-8333-333333333333";
const code = (id: string) => `studio_${id.replaceAll("-", "")}`;

beforeEach(() => {
  projects.clear();
  for (const key of Object.keys(db)) delete db[key];
  db.subjects = [
    { id: "math", code: "math", kind: "school_subject", name_uk: "Математика", active: true, is_stub: false, name: "Математика" },
    { id: "c1", code: code(P1), kind: "course", name_uk: "Дроби", active: true },
    { id: "c2", code: code(P2), kind: "course", name_uk: "Як працює ШІ", active: true },
    { id: "c3", code: code(P3), kind: "course", name_uk: "Великий курс", active: true },
  ];
  db.topics = [{ id: "t1", subject_id: "c1" }, { id: "t2", subject_id: "c2" }, { id: "t3", subject_id: "c3" }];
  db.literature_v3_lessons = [{ id: "l1", subject_id: "c1" }];
  db.jobs = [{ id: "d1", type: "presentation.deck", payload: { subjectId: "c1", revision: 0, generated: { href: "", wishes: "", standaloneCourse: true } } }];
  const single = (title: string, idea: string, subjectId: string) => studioProjectFixture({ state: "published", request: { ...studioProjectFixture().request, title, idea }, publication: { subjectId, packageId: "p", lessons: [] } });
  projects.set(P1, single("Дроби", "Підготуй урок до шкільної теми «Дроби» з предмета «Математика».", "c1"));
  projects.set(P2, single("Як працює ШІ", "Цікавий урок про нейромережі для дитини", "c2"));
  projects.set(P3, studioProjectFixture({ state: "published", request: { ...studioProjectFixture().request, lessonCount: 8 } }));
});

it("moves a school lesson from its own course to the school subject and switches the empty course off", async () => {
  const report = await tidyChildContent("family");
  expect(report.moved).toContainEqual({ from: "c1", title: "Дроби", to: "math", target: "school" });
  expect(db.topics!.find(t => t.id === "t1")!.subject_id).toBe("math");
  expect(db.literature_v3_lessons![0]!.subject_id).toBe("math");
  const deck = db.jobs![0]!.payload as { subjectId: string; generated: { standaloneCourse?: boolean } };
  expect(deck.subjectId).toBe("math"); expect(deck.generated.standaloneCourse).toBeUndefined();
  expect(projects.get(P1)!.publication!.subjectId).toBe("math"); expect(projects.get(P1)!.request.subjectId).toBe("math");
  expect(db.subjects!.find(s => s.id === "c1")!.active).toBe(false);
});

it("gathers other single lessons into one shared course and leaves real courses alone", async () => {
  const report = await tidyChildContent("family");
  expect(report.moved).toContainEqual({ from: "c2", title: "Як працює ШІ", to: "shared", target: "shared" });
  expect(db.topics!.find(t => t.id === "t2")!.subject_id).toBe("shared");
  expect(db.subjects!.find(s => s.id === "shared")!.active).toBe(true);
  expect(db.topics!.find(t => t.id === "t3")!.subject_id).toBe("c3");
  expect(db.subjects!.find(s => s.id === "c3")!.active).toBe(true);
});

it("does nothing the second time", async () => {
  await tidyChildContent("family");
  const again = await tidyChildContent("family");
  expect(again.moved).toEqual([]); expect(again.skipped).toEqual([]);
});

it("moves a lesson from «Цікаві уроки» to its school subject once it is recognised, even a «скоро» subject", async () => {
  db.subjects!.push({ id: "shared", code: "studio_single_lessons", kind: "course", name_uk: "Цікаві уроки", active: true });
  db.subjects!.push({ id: "it", code: "it", kind: "school_subject", name_uk: "Інформатика", name: "Інформатика", active: false, is_stub: true });
  const P4 = "44444444-4444-4444-8444-444444444444";
  const project = studioProjectFixture({ state: "published", request: { ...studioProjectFixture().request, title: "Безпека в соціальних мережах", idea: "Як поводитись у соцмережах" }, publication: { subjectId: "shared", packageId: "pk4", lessons: [{ id: "l4", topicId: "t4", title: "Безпека в соціальних мережах" }] } });
  projects.set(P4, project);
  db.jobs!.push({ id: P4, type: "studio.project", payload: project as unknown as Record<string, unknown> });
  db.jobs!.push({ id: `deck:${P4}:0`, type: "presentation.deck", payload: { subjectId: "shared", revision: 0 } });
  db.topics!.push({ id: "t4", subject_id: "shared" }); db.literature_v3_lessons!.push({ id: "l4", subject_id: "shared", package_id: "pk4" });
  db.literature_v3_packages = [{ id: "pk4", subject_id: "shared" }];
  const report = await tidyChildContent("family");
  expect(report.moved).toContainEqual(expect.objectContaining({ to: "it", target: "school" }));
  expect(db.topics!.find(t => t.id === "t4")!.subject_id).toBe("it");
  expect(db.literature_v3_packages[0]!.subject_id).toBe("it");
  expect((db.jobs!.find(j => j.id === `deck:${P4}:0`)!.payload as { subjectId: string }).subjectId).toBe("it");
  expect(db.subjects!.find(s => s.id === "it")).toMatchObject({ active: true, is_stub: false });
  expect(projects.get(P4)!.publication!.subjectId).toBe("it");
});

it("moves a presentation-only lesson out of «Цікаві уроки» by its own source text", async () => {
  db.subjects!.push({ id: "shared", code: "studio_single_lessons", kind: "course", name_uk: "Цікаві уроки", active: true });
  db.subjects!.push({ id: "tech", code: "tech", kind: "school_subject", name_uk: "Технології", name: "Технології", active: true, is_stub: true });
  db.jobs!.push({ id: "d9", type: "presentation.deck", payload: { subjectId: "shared", topicId: null, title: "Текстильні й природні матеріали", revision: 0, generated: { href: "", wishes: "", source: "Підготуй урок до шкільної теми «Матеріали» з предмета «Технології».", standaloneCourse: true } } });
  await tidyChildContent("family");
  const deck = db.jobs!.find(j => j.id === "d9")!.payload as { subjectId: string; generated: { standaloneCourse?: boolean } };
  expect(deck.subjectId).toBe("tech"); expect(deck.generated.standaloneCourse).toBeUndefined();
  expect(db.subjects!.find(s => s.id === "tech")).toMatchObject({ is_stub: false, active: true });
  expect(db.subjects!.find(s => s.id === "shared")!.active).toBe(true); // «Як працює ШІ» stays there
});
