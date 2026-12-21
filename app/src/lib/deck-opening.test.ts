import { describe, expect, it } from "vitest";
import { coverNarration, lessonPromise, outroSlide, playlistUrl, withPlaylistLink } from "./deck-opening";

describe("D-176 lesson opening and playlist invitation", () => {
  it("takes the council's promise, else its «know» goals, as short lowercase items", () => {
    expect(lessonPromise({ promise: ["Як жили діти в Шумері.", "Афіни і Спарта", "чому Ніл розливався"] })).toEqual(["як жили діти в Шумері", "Афіни і Спарта", "чому Ніл розливався"]);
    expect(lessonPromise({ goals: { know: ["Що таке вітер", "Як виникають бризи", "Що таке мусон", "Зайве"] } })).toEqual(["що таке вітер", "як виникають бризи", "що таке мусон"]);
    expect(lessonPromise(undefined)).toEqual([]);
    expect(lessonPromise({ promise: ["x".repeat(90)] })).toEqual([]);
  });

  it("says the title and what the child will learn, or the old short line", () => {
    expect(coverNarration("Вітер", ["що таке вітер", "як виникають бризи"])).toBe("«Вітер». За ці хвилини ти дізнаєшся: що таке вітер і як виникають бризи. Почнімо!");
    expect(coverNarration("Вітер", ["а", "б", "в"])).toContain("а, б і в");
    expect(coverNarration("Вітер")).toBe("Тема уроку — «Вітер». Почнімо!");
  });

  it("ends every lesson with the playlist invitation", () => {
    const slide = outroSlide();
    expect(slide.outro).toBe(true);
    expect(slide.narration).toContain("плейлисті");
  });

  it("puts one playlist line after the first paragraph and replaces an old one", () => {
    const text = "Про вітер і бризи.\n\nРозділи уроку:\n00:00 Вступ";
    const once = withPlaylistLink(text, "PL1", "Географія · 6 клас");
    expect(once).toBe(`Про вітер і бризи.\n\n▶ Усі уроки «Географія · 6 клас» підряд: ${playlistUrl("PL1")}\n\nРозділи уроку:\n00:00 Вступ`);
    expect(withPlaylistLink(once, "PL1", "Географія · 6 клас")).toBe(once);
    const moved = withPlaylistLink(once, "PL2", "Географія · 6 клас");
    expect(moved).toContain("list=PL2"); expect(moved).not.toContain("list=PL1");
    expect(withPlaylistLink("", "PL1", "Історія")).toContain("list=PL1");
    expect(withPlaylistLink("я".repeat(2399), "PL1", "Історія")).toBe("я".repeat(2399));
  });
});

describe("news issue ending (D-237, 2026-12-21)", () => {
  it("invites to the weekly news playlist, never to course modules", async () => {
    const { outroSlide } = await import("./deck-opening");
    const slide = outroSlide({ audience: "adult", news: { issueId: "x" } });
    expect(slide.narration).toContain("Новини ШІ щотижня");
    expect(slide.narration).not.toMatch(/модул|курс|чек-лист/u);
    expect(outroSlide({ audience: "adult" }).narration).toContain("модулі");
  });
});
