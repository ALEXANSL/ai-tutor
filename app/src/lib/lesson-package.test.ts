import { describe, expect, it } from "vitest";
import { lessonHash, readLesson, reviewProblems, type LessonReview } from "./lesson-package";

const raw = { title: "Урок", subject: "Математика", math: true, slides: [{ heading: "Початок", narration: "Слово.", cover: true }, { heading: "Пряма", narration: "Дивись.", sketch: { figures: [] } }], facts: [{ slide: 2, claim: "a", source: "https://example.org", quote: "a" }] };
const lesson = readLesson(raw);
const review = (patch: Partial<LessonReview> = {}): LessonReview => ({ lesson: lessonHash(lesson), author: "claude", reviewer: "chatgpt", slidesSeen: [1, 2], factsChecked: true, issues: [], summary: "Добре", ...patch });
const critical = { slide: 2, severity: "critical" as const, where: "screen" as const, problem: "Немає точки", fix: "Додай точку" };

describe("lessons made in the subscriptions (D-267)", () => {
  it("fills in what a slide does not have and refuses a broken one", () => {
    expect(lesson.slides[1]).toMatchObject({ visualType: "none", sketch: { svg: "", labels: [], figures: [] }, diagram: { items: [] } });
    expect(() => readLesson({ ...raw, slides: [{ heading: "Без голосу" }] })).toThrow();
  });
  it("accepts a lesson another company read whole, small remarks included", () => {
    expect(reviewProblems(lesson, review({ issues: [{ ...critical, severity: "minor" }] }))).toEqual([]);
  });
  it("names every reason a lesson may not go to the app", () => {
    for (const patch of [{ lesson: "other" }, { reviewer: "claude" as const }, { slidesSeen: [1] }, { factsChecked: false }, { issues: [critical] }])
      expect(reviewProblems(lesson, review(patch))).toHaveLength(1);
  });
  it("any changed word needs a new reading", () => {
    const changed = readLesson({ ...raw, slides: [raw.slides[0], { ...raw.slides[1], narration: "Дивись сюди." }] });
    expect(reviewProblems(changed, review())[0]).toMatch(/changed/);
  });
});
