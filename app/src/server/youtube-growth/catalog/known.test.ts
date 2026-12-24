import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => { throw new Error("not used"); } }));
vi.mock("../auth/connection", () => ({ connectionId: () => "" }));
import type { FamilyScope } from "@/server/db/family-scope";
import { knownVideos } from "./known";

const id = (n: number) => `TEST${String(n).padStart(7, "0")}`;
const scope = (rows: Record<string, unknown[]>, broken = "") => ({ select: () => ({ eq: (_c: string, type: string) => ({ returns: async () => ({ data: rows[type] ?? [], error: type === broken ? { code: "x" } : null }) }) }) }) as unknown as FamilyScope;
const rows = {
  "presentation.deck": [
    { id: "d1", title: "Піраміди", digest: "false", youtube: { videoId: id(1), videoAt: "2026-12-01" }, short: { videoId: id(2) }, course: null },
    { id: "d2", title: "Module 1", digest: "false", youtube: { videoId: id(3) }, short: null, course: { audience: "adult", language: "en" } },
    { id: "d3", title: "Від автора", digest: "true", youtube: { videoId: id(4) }, short: null, course: null },
    { id: "d4", title: "Ще без відео", digest: "false", youtube: null, short: null, course: null },
  ],
  "scenario.series": [{ id: "s1", request: { title: "Діно" }, episodes: [{ youtube: { videoId: id(5) } }, { videoUrl: `https://youtu.be/${id(6)}` }, {}] }],
  "news.issue": [{ id: "n1", title: "Новини", videoId: null, reels: { uk: { videoId: id(7) }, en: { videoId: id(8) } } }],
};
it("names the channel and the source of every uploaded video", async () => {
  const all = await knownVideos("F", scope(rows));
  expect([...all.values()].map(v => [v.videoId, v.kind, v.type, v.jobId, v.language])).toEqual([
    [id(1), "kids", "lesson", "d1", "uk"], [id(2), "kids", "short", "d1", "uk"], [id(3), "adult", "course_module", "d2", "en"], [id(4), "kids", "other", "d3", "uk"],
    [id(5), "kids", "other", "s1", "uk"], [id(6), "kids", "other", "s1", "uk"], [id(7), "adult", "news", "n1", "uk"], [id(8), "adult", "news", "n1", "en"],
  ]);
  expect(all.get(id(2))!.parentVideoId).toBe(id(1));
});
it("does not pass a part that failed for an empty one", () => expect(knownVideos("F", scope(rows, "news.issue"))).rejects.toMatchObject({ code: "storage_unavailable" }));
