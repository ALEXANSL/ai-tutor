import { describe, expect, it } from "vitest";
import { pairVersions } from "./CourseList";

describe("D-235 course language versions", () => {
  it("puts each English version right after its Ukrainian course", () => {
    const courses = [{ id: "en", versionOf: "uk" }, { id: "other", versionOf: null }, { id: "uk", versionOf: null }, { id: "lost", versionOf: "gone" }];
    expect(pairVersions(courses).map(course => course.id)).toEqual(["other", "uk", "en", "lost"]);
  });
});
