import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => { throw new Error("not used"); } }));
vi.mock("@/server/decks/lesson-deck", () => ({ studioDeckId: (_f: string, project: string, i: number) => `${project}-${i}` }));
vi.mock("../auth/connection", () => ({ connectionId: () => "" }));
import type { FamilyScope } from "@/server/db/family-scope";
import { readCatalog } from "./known";

const id = (n: number) => `TEST${String(n).padStart(7, "0")}`;
const scope = (rows: Record<string, unknown[]>, broken = "") => ({ select: (table: string) => table === "subjects" ? { returns: async () => ({ data: rows.subjects ?? [], error: broken === table ? { code: "x" } : null }) } : ({ eq: (_c: string, type: string) => ({ returns: async () => ({ data: rows[type] ?? [], error: type === broken ? { code: "x" } : null }) }) }) }) as unknown as FamilyScope;
const rows = {
  "presentation.deck": [
    { id: "d1", title: "Піраміди", subjectId: "history", digest: "false", youtube: { videoId: id(1), videoAt: "2026-12-01" }, short: { videoId: id(2) }, course: null },
    { id: "c1-1", title: "Module 1", digest: "false", youtube: { videoId: id(3) }, short: null, course: { audience: "adult", language: "en" } },
    { id: "d3", title: "Від автора", digest: "true", youtube: { videoId: id(4) }, short: null, course: null },
    { id: "d4", title: "Ще без відео", digest: "false", youtube: null, short: null, course: null },
  ],
  "studio.project": [{ id: "c1", title: "ChatGPT for Everyday Life", lessonCount: "18", output: "presentation", audience: "adult" }],
  subjects: [{ id: "history", name: "Історія" }],
  "scenario.series": [{ id: "s1", request: { title: "Діно" }, episodes: [{ youtube: { videoId: id(5) } }, { videoUrl: `https://youtu.be/${id(6)}` }, {}] }],
  "news.issue": [{ id: "n1", title: "Новини", videoId: null, reels: { uk: { videoId: id(7) }, en: { videoId: id(8) } } }],
};
it("names the channel and the source of every uploaded video", async () => {
  const { videos: all, lessons } = await readCatalog("F", scope(rows));
  expect([...all.values()].map(v => [v.videoId, v.kind, v.type, v.jobId, v.language, v.group])).toEqual([
    [id(1), "kids", "lesson", "d1", "uk", "Історія"], [id(2), "kids", "short", "d1", "uk", "Історія"], [id(3), "adult", "course_module", "c1-1", "en", "ChatGPT for Everyday Life"], [id(4), "kids", "other", "d3", "uk", null],
    [id(5), "kids", "other", "s1", "uk", null], [id(6), "kids", "other", "s1", "uk", null], [id(7), "adult", "news", "n1", "uk", "Новини ШІ"], [id(8), "adult", "news", "n1", "en", "Новини ШІ"],
  ]);
  expect([...lessons.keys()]).toEqual(["d1", "c1-1", "d3", "d4"]);
});
it("does not pass a part that failed for an empty one", () => Promise.all(["news.issue", "subjects", "studio.project"].map(part => expect(readCatalog("F", scope(rows, part))).rejects.toMatchObject({ code: "storage_unavailable" }))));
