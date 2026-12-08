import { describe, expect, it } from "vitest";
import { missingPictures, qualityDecision, type LessonQuality } from "./youtube-quality";

const good = { facts: 5, age: 5, safety: 5, clarity: 4, visuals: 4 };
const issue = (slide: number, where: "narration" | "screen" | "picture" = "narration", severity: "critical" | "minor" = "critical") =>
  ({ slide, severity, where, problem: "дата неправильна", fixedNarration: where === "narration" ? "Виправлений текст." : "" });
const q = (scores: LessonQuality["scores"], issues: LessonQuality["issues"] = []): LessonQuality => ({ scores, summary: "Підсумок.", issues });

describe("qualityDecision (D-150)", () => {
  it("publishes a good lesson, minor remarks do not hold it", () => {
    expect(qualityDecision(q(good, [issue(2, "narration", "minor")]), 10, 0)).toEqual({ action: "publish" });
  });
  it("re-voices only the slides with a wrong narration", () => {
    expect(qualityDecision(q({ ...good, facts: 3 }, [issue(2), issue(5), issue(5)]), 10, 0))
      .toEqual({ action: "fix", fixes: [{ index: 1, narration: "Виправлений текст." }, { index: 4, narration: "Виправлений текст." }] });
  });
  it("holds after one automatic fix did not help", () => {
    const d = qualityDecision(q({ ...good, facts: 3 }, [issue(2)]), 10, 1);
    expect(d.action).toBe("hold");
    expect(d.action === "hold" && d.reasons[0]).toContain("Слайд 2");
  });
  it("holds problems on screen or in pictures, which re-voicing cannot fix", () => {
    expect(qualityDecision(q(good, [issue(3, "picture")]), 10, 0).action).toBe("hold");
    expect(qualityDecision(q(good, [issue(3), issue(4, "screen")]), 10, 0).action).toBe("hold");
  });
  it("holds low scores without a concrete fix and unsafe lessons", () => {
    expect(qualityDecision(q({ ...good, clarity: 2 }), 10, 0).action).toBe("hold");
    expect(qualityDecision(q({ ...good, safety: 2 }, [issue(1)]), 10, 0).action).toBe("hold");
  });
  it("ignores slide numbers outside the lesson", () => {
    expect(qualityDecision(q(good, [issue(40)]), 10, 0).action).toBe("hold");
  });
});

describe("missingPictures (D-172)", () => {
  const pic = { visualType: "illustration", visual: { kind: "ai", path: "p.jpg" } };
  const bare = { visualType: "illustration", visual: { kind: "none" } };
  it("holds a lesson when many planned pictures are missing", () => {
    const slides = [{ cover: true as const, visualType: "none" }, ...Array(30).fill(pic), ...Array(20).fill(bare)];
    expect(missingPictures(slides)).toEqual({ planned: 50, missing: 20, hold: true });
  });
  it("lets a lesson through with a couple of gaps and ignores slides without a planned picture", () => {
    const slides = [...Array(18).fill(pic), ...Array(2).fill(bare), ...Array(5).fill({ visualType: "none", visual: { kind: "none" } })];
    expect(missingPictures(slides).hold).toBe(false);
  });
});
