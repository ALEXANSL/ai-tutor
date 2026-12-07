import { describe, expect, it } from "vitest";
import { courseProgress } from "./course-studio";

describe("courseProgress (D-169)", () => {
  it("counts lessons before the one in work", () => {
    expect(courseProgress({ state: "generating", planned: 8, requested: 8, cursor: 3 })).toEqual({ ready: 3, total: 8 });
  });
  it("uses the requested count until the plan exists", () => {
    expect(courseProgress({ state: "planning", planned: 0, requested: 10, cursor: 0 })).toEqual({ ready: 0, total: 10 });
  });
  it("a finished course has every planned lesson", () => {
    expect(courseProgress({ state: "published", planned: 7, requested: 8, cursor: 6 })).toEqual({ ready: 7, total: 7 });
  });
});
