import { describe, expect, it, vi } from "vitest";
vi.mock("./store", () => ({ readStudioProject: vi.fn(), saveStudioProject: vi.fn(), createStudioProject: vi.fn(), STUDIO_STEP: "studio.step" }));
import { studioPlanNeedsApproval, studioRequestSchema, type StudioLesson } from "@/lib/studio";
import { studioLessonFixture, studioPlanFixture, studioProjectFixture } from "./__fixtures__/project";
import { canMakeEnglishVersion, englishVersionId, englishVersionRequest } from "./language-versions";
import { studioAudienceRules } from "./prompts";
import { validateStudioLesson } from "./workflow";
import { studioDeckCourse, adultLength } from "./decks";
import { courseModuleTitle } from "@/lib/narrated-deck";
import { videoTitle } from "@/lib/youtube-metadata";
import { universalTitle } from "@/lib/universal-lesson";

const ukId = "11111111-1111-4111-8111-111111111111";
const adult = (changes: Record<string, unknown> = {}) => studioProjectFixture({
  plan: studioPlanFixture,
  request: { ...studioProjectFixture().request, audience: "adult", language: "uk", subjectId: null, topicId: null, targetLanguage: null, lessonCount: studioPlanFixture.lessons.length, ...changes },
});
const englishText = "A requirement describes what the business needs, why it matters and how we will know it is done. ".repeat(8);
const englishLesson: StudioLesson = {
  title: "Writing clear requirements", objectives: ["Write a testable requirement"],
  blocks: [
    { title: "Why it matters", kind: "explanation", text: englishText, narration: "" },
    { title: "A real case", kind: "example", text: englishText, narration: "" },
    { title: "Your turn", kind: "practice", text: englishText, narration: "" },
  ],
  questions: [
    { prompt: "Which requirement is testable?", options: ["The page loads in 2 seconds", "The page is fast", "Users like the page"], correctIndex: 0, explanation: "It can be measured." },
    { prompt: "Who confirms a requirement?", options: ["The stakeholder", "Nobody", "Only the developer"], correctIndex: 0, explanation: "The stakeholder owns the need." },
  ],
  sourceIds: [], enrichmentNote: "Добавлено з загальних знань.", adultAssistance: "",
};
const asModel = (lesson: StudioLesson) => ({ ...lesson, blocks: lesson.blocks.map(block => ({ ...block, narration: null })) });

describe("D-200 adult courses", () => {
  it("lets a 20-minute module run longer but keeps a shorter length the parent chose", () => {
    expect(adultLength(20)).toBe("Тривалість модуля: 20–28 хвилин. Зміст плану не скорочуй.");
    expect(adultLength(15)).toBe("Тривалість модуля: до 15 хвилин.");
    expect(adultLength(45)).toBe("Тривалість модуля: 20–28 хвилин. Зміст плану не скорочуй.");
  });

  it("keeps adult courses away from school subjects and English away from kids' courses", () => {
    const base = studioProjectFixture().request;
    expect(studioRequestSchema.safeParse({ ...base, audience: "adult", language: "en", subjectId: null, topicId: null }).success).toBe(true);
    expect(studioRequestSchema.safeParse({ ...base, audience: "adult", subjectId: "22222222-2222-4222-8222-222222222222" }).success).toBe(false);
    expect(studioRequestSchema.safeParse({ ...base, language: "en" }).success).toBe(false);
    expect(studioRequestSchema.safeParse({ ...base, audience: "adult", language: "en", alsoEnglish: true, subjectId: null }).success).toBe(false);
  });

  it("gives adult rules to the AI team, and English rules only to the English version", () => {
    expect(studioAudienceRules({})).toBe("");
    const uk = studioAudienceRules({ audience: "adult", language: "uk" });
    expect(uk).toContain("Ноулз"); expect(uk).not.toContain("АНГЛІЙСЬКОЮ");
    expect(studioAudienceRules({ audience: "adult", language: "en" })).toContain("АНГЛІЙСЬКОЮ");
  });

  it("voices every block of an English course in English and rejects Ukrainian learner text", () => {
    const project = adult({ language: "en" });
    const lesson = validateStudioLesson(project, asModel(englishLesson), []);
    expect(lesson.blocks.every(block => block.narrationLanguage === "en-GB" && block.narration.startsWith("A requirement"))).toBe(true);
    expect(() => validateStudioLesson(project, studioLessonFixture, [])).toThrow("STUDIO-ENGLISH-CONTENT");
  });

  it("makes the English version a separate course that follows the Ukrainian plan", () => {
    const project = adult({ alsoEnglish: true, sourceText: "Мої нотатки" });
    expect(canMakeEnglishVersion(project)).toBe(true);
    const request = englishVersionRequest(ukId, project);
    expect(request).toMatchObject({ audience: "adult", language: "en", versionOf: ukId, lessonCount: project.request.lessonCount });
    expect(request.alsoEnglish).toBeUndefined();
    expect(request.sourceText).toContain(studioPlanFixture.lessons[0]!.title);
    expect(request.sourceText).toContain("Мої нотатки");
    // D-234: local examples are adapted; Ukrainian screenshots and voice stay with the Ukrainian course; the plan stops for review.
    expect(request.sourceText).toContain("Lviv");
    const withShots = englishVersionRequest(ukId, { ...project, request: { ...project.request, output: "presentation", voiceId: "A".repeat(20), media: [{ path: "course-media/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.png", caption: "Модуль 1. Головний екран" }] } });
    expect(withShots.media).toBeUndefined(); expect(withShots.voiceId).toBeUndefined();
    expect(studioPlanNeedsApproval({ ...request, mode: "course", lessonCount: 18 })).toBe(true);
    expect(englishVersionId(ukId)).toBe(englishVersionId(ukId.toUpperCase()));
    expect(canMakeEnglishVersion({ ...project, languageVersions: { en: englishVersionId(ukId) } })).toBe(false);
    expect(canMakeEnglishVersion(adult({ language: "en" }))).toBe(false);
    expect(canMakeEnglishVersion(studioProjectFixture({ plan: studioPlanFixture }))).toBe(false);
  });
});

describe("D-203 course modules", () => {
  const family = "22222222-2222-4222-8222-222222222222";
  const shot = { path: `course-media/${family}/33333333-3333-4333-8333-333333333333.png`, caption: "Фейковий магазин: оплата лише на картку" };
  it("accepts the author's screenshots only for presentations, with a caption and a safe path", () => {
    const base = { ...adult().request, output: "presentation" as const };
    expect(studioRequestSchema.safeParse({ ...base, media: [shot] }).success).toBe(true);
    expect(studioRequestSchema.safeParse({ ...base, output: undefined, media: [shot] }).success).toBe(false);
    expect(studioRequestSchema.safeParse({ ...base, media: [{ ...shot, caption: "" }] }).success).toBe(false);
    expect(studioRequestSchema.safeParse({ ...base, media: [{ ...shot, path: "deck-images/../secret.png" }] }).success).toBe(false);
  });
  it("marks presentations of a course as course modules (adult, English, screenshots); single lessons stay lessons", () => {
    expect(studioDeckCourse(adult({ output: "presentation", media: [shot] }))).toEqual({ audience: "adult", media: [shot] });
    expect(studioDeckCourse(adult({ output: "presentation", language: "en" }))).toEqual({ audience: "adult", language: "en" });
    expect(studioDeckCourse(studioProjectFixture({ request: { ...studioProjectFixture().request, lessonCount: 6, output: "presentation" } }))).toEqual({});
    expect(studioDeckCourse(studioProjectFixture({ request: { ...studioProjectFixture().request, output: "presentation" } }))).toBeUndefined();
  });
  it("D-226: adult course modules are numbered «Модуль N.», children's course modules are not", () => {
    expect(studioDeckCourse(adult({ output: "presentation" }), 2)).toEqual({ audience: "adult", module: 3 });
    expect(studioDeckCourse(studioProjectFixture({ request: { ...studioProjectFixture().request, lessonCount: 6, output: "presentation" } }), 2)).toEqual({});
    expect(courseModuleTitle("Переклад і листи", 3)).toBe("Модуль 3. Переклад і листи");
    expect(courseModuleTitle("Модуль 7: Переклад і листи", 3)).toBe("Модуль 3. Переклад і листи");
    expect(courseModuleTitle("Translation and letters", 3, "en")).toBe("Module 3. Translation and letters");
    expect(videoTitle("Модуль 3. Переклад і листи")).toBe("Модуль 3. Переклад і листи");
    expect(universalTitle("Модуль 3. Переклад і листи")).toBe("Модуль 3. Переклад і листи");
  });
});
