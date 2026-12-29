import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/router", () => ({ callStructured: vi.fn(), defaultRouterDeps: { providers: { structured: {} } } }));
vi.mock("./store", () => ({ updateDeck: vi.fn() }));
vi.mock("./lesson-content", () => ({ lessonSlideSource: vi.fn() }));
vi.mock("@/server/studio/gemini", () => ({ geminiStudio: vi.fn() }));
vi.mock("@/server/quality/rules", () => ({ qualitySettings: vi.fn(), ownerRules: async () => "" }));
vi.mock("@/server/quality/research", () => ({ researchBrief: vi.fn() }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn() }));
import { courseTeamAddendum, DECK_MAX_SLIDES, finalPlan, ownMediaList } from "./team";
import { needsEditing, nextTeamRole, type DeckReview } from "@/lib/deck-team";
import { ownMediaVisual } from "./visuals";
import { speechText } from "./speech";
import { youtubeUploadWanted } from "@/server/youtube/publish";
import type { NarratedDeck } from "@/lib/narrated-deck";

const slide = { heading: "Перевірте адресу сайту", takeaway: "Фейкова адреса відрізняється однією літерою", screen: "скріншот", narration: "Подивіться на адресний рядок.", caption: "", visualType: "photo", places: [], photoQuery: "own:own-1", imagePrompt: "", diagram: { layout: "cards", items: [] } };
const shot = { path: "course-media/f/1.png", caption: "Фейковий магазин" };

describe("D-203 course modules", () => {
  it("gives the team the course rules; adult, English and screenshot rules only when they apply", () => {
    expect(courseTeamAddendum("teacher", undefined)).toBe("");
    expect(courseTeamAddendum("analyst", { audience: "adult" })).toBe("");
    const kids = courseTeamAddendum("teacher", {});
    expect(kids).toContain("Без води"); expect(kids).not.toContain("дорослі слухачі");
    const adult = courseTeamAddendum("review", { audience: "adult", language: "en", media: [shot] });
    expect(adult).toContain("дорослі слухачі"); expect(adult).toContain("природною англійською"); expect(adult).toContain("own:own-N"); expect(adult).toContain("суворіша");
    expect(ownMediaList({ media: [shot] })).toEqual([{ key: "own-1", caption: "Фейковий магазин" }]);
  });
  it("does not cut an adult module to 20 minutes, and its length fits the slide limit (Alex 2026-12-29)", () => {
    for (const role of ["council", "teacher", "review", "editor"] as const) {
      const adult = courseTeamAddendum(role, { audience: "adult" });
      expect(adult).toContain("звичайний модуль — 20–28 хвилин, 36–52 мікрослайди"); expect(adult).not.toContain("Модуль триває не довше 20 хвилин");
      expect(courseTeamAddendum(role, {})).toContain("Модуль для дитини триває не довше 20 хвилин");
    }
    expect(courseTeamAddendum("review", { audience: "adult" })).toContain("не скорочуй за саму довжину");
    expect(DECK_MAX_SLIDES).toBeGreaterThanOrEqual(52);
  });

  it("is stricter: a 4 goes to the editor, and a second round always follows", () => {
    const review: DeckReview = { verdict: "ok", scores: { facts: 5, coverage: 4, age: 5, pedagogy: 5, voice: 5, visuals: 5 }, summary: "", fixes: [] };
    expect(needsEditing(review)).toBe(false);
    expect(needsEditing(review, true)).toBe(true);
    expect(nextTeamRole({ factSheet: {} as never, research: { skipped: "off" }, brief: {} as never, script: { slides: [] }, draft: { slides: [] }, review, strict: true })).toBe("editor");
  });
  it("opens and closes adult and English modules for their audience and the adult channel", () => {
    const adult = finalPlan("Безпечні покупки", [slide], { brief: { promise: ["як розпізнати фейковий магазин"] } as never }, undefined, { audience: "adult" });
    expect(adult.slides[0]!.narration).toContain("ви дізнаєтеся");
    expect(adult.slides.at(-1)!.takeaway).toContain("AI-TUTOR-EDU");
    const english = finalPlan("Safe shopping", [{ ...slide, heading: "Check the address", takeaway: "A fake address differs by one letter", narration: "Look at the address bar." }], { brief: { promise: ["how to spot a fake shop"] } as never }, undefined, { audience: "adult", language: "en" });
    expect(english.slides[0]!.narration).toBe("“Safe shopping”. In the next few minutes you will learn how to spot a fake shop. Let’s begin.");
    expect(english.slides.at(-1)!.heading).toBe("What’s next?");
    const kids = finalPlan("Динозаври", [slide]);
    expect(kids.slides.at(-1)!.takeaway).toContain("AI-TUTOR");
    expect(kids.slides.at(-1)!.takeaway).not.toContain("EDU");
  });
  it("shows the author's screenshot only by a key the course has", () => {
    expect(ownMediaVisual(slide, { media: [shot] })).toEqual({ kind: "screen", path: shot.path, credit: "Скріншот автора курсу" });
    expect(ownMediaVisual({ ...slide, photoQuery: "own:own-2" }, { media: [shot] })).toBeUndefined();
    expect(ownMediaVisual(slide, undefined)).toBeUndefined();
  });
  it("reads English narration as written and keeps adult modules off the children's channel", () => {
    expect(speechText("Open the PDF.", true)).toBe("Open the PDF.");
    const deck = { state: "ready", published: true, video: { state: "ready", at: "2026-12-16" }, generated: { href: "", wishes: "", course: { audience: "adult" } } } as unknown as NarratedDeck;
    expect(youtubeUploadWanted(deck, { auto: true }, true)).toBe(false);
    expect(youtubeUploadWanted({ ...deck, generated: { href: "", wishes: "" } }, { auto: true })).toBe(true);
  });
  it("D-233: adult courses never read the book aloud, and a request slide keeps the author's screenshot", () => {
    const team = { verbatim: [true], script: { slides: [{ narration: "First, turn off the water supply." }] } } as never;
    const adult = finalPlan("Побут", [{ ...slide, photoQuery: "" }], team, undefined, { audience: "adult" });
    expect(adult.slides[1]!.narration).toBe("Подивіться на адресний рядок.");
    expect((adult.slides[1] as { reading?: boolean }).reading).toBeUndefined();
    const example = { kind: "text" as const, language: "", source: "Допоможи прибрати дві кімнати.", highlight: [], showResult: false, result: "" };
    const withShot = finalPlan("Побут", [{ ...slide, example }], {}, undefined, { audience: "adult" }).slides[1]!;
    expect(withShot.example?.source).toContain("Допоможи");
    expect(withShot.visual).toBeUndefined();
    expect(withShot.visualType).toBe("photo");
    const noShot = finalPlan("Побут", [{ ...slide, photoQuery: "", example }], {}, undefined, { audience: "adult" }).slides[1]!;
    expect(noShot.visual).toEqual({ kind: "example" });
  });
});

describe("weekly AI news issue deck (D-237)", () => {
  it("gets the news rules instead of the course rules, and the strictest review", () => {
    const news = { audience: "adult" as const, news: { issueId: "i" } };
    const teacher = courseTeamAddendum("teacher", news);
    expect(teacher).toContain("щотижневий огляд новин ШІ");
    expect(teacher).not.toContain("Довжина модуля — за його змістом");
    expect(courseTeamAddendum("review", news)).toContain("Рецензія новинного випуску");
    expect(courseTeamAddendum("teacher", news)).not.toContain("Рецензія новинного випуску");
  });
});
