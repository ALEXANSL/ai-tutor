import { describe, expect, it } from "vitest";
import { isThinAutoDescription, matchLesson, matchPlaylist, playlistGrade, playlistKey, playlistTitle, prettySubject, videoDescription, videoTags, videoTitle } from "./youtube-metadata";

describe("youtube metadata (ADR-054)", () => {
  const channel = [
    { id: "geo", title: "ГЕОГРАФІЯ" },
    { id: "hist", title: "ІСТОРІЯ" },
    { id: "lit", title: "УКРАЇНСЬКА ЛІТЕРАТУРА 6 КЛАС НУШ" },
  ];

  it("reuses the parent's own playlists whatever the case or grade suffix", () => {
    expect(matchPlaylist("Географія", 6, channel)?.id).toBe("geo");
    expect(matchPlaylist("Історія", 6, channel)?.id).toBe("hist");
    expect(matchPlaylist("Українська література", 6, channel)?.id).toBe("lit");
    expect(matchPlaylist("Математика", 6, channel)).toBeUndefined();
  });

  it("never puts a 7th-grade lesson into the 6th-grade playlist", () => {
    const graded = [{ id: "h6", title: "Історія · 6 клас" }];
    expect(matchPlaylist("Історія", 7, graded)).toBeUndefined();
    expect(matchPlaylist("Історія", 6, [...graded, { id: "old", title: "ІСТОРІЯ" }])?.id).toBe("h6");
  });

  it("names playlists in one house format", () => {
    expect(playlistTitle("ІСТОРІЯ", 6)).toBe("Історія · 6 клас");
    expect(playlistTitle("Українська література", 7)).toBe("Українська література · 7 клас");
    expect(playlistGrade("УКРАЇНСЬКА ЛІТЕРАТУРА 6 КЛАС НУШ")).toBe(6);
    expect(playlistGrade("Історія · 7 клас")).toBe(7);
    expect(playlistGrade("ІСТОРІЯ")).toBeUndefined();
    expect(playlistKey("Історія · 6 клас")).toBe(playlistKey("ІСТОРІЯ"));
    expect(prettySubject("Українська література")).toBe("Українська література");
    expect(playlistTitle("ІСТОРІЯ", null)).toBe("Історія");
    expect(matchPlaylist("Історія", null, [{ id: "h6", title: "Історія · 6 клас" }])?.id).toBe("h6");
  });

  it("writes a description from the lesson plan within YouTube's limits", () => {
    const text = videoDescription({ title: "Держави Стародавнього Сходу", subject: "ІСТОРІЯ", grade: 6, headings: ["Держави Стародавнього Сходу", "Єгипет", "Месопотамія"], takeaways: ["Перші держави виникли біля річок."] });
    expect(text).toContain("урок з предмета «Історія», 6 клас");
    expect(text).toContain("1. Єгипет");
    expect(text).toContain("• Перші держави виникли біля річок.");
    expect(text).not.toContain("1. Держави Стародавнього Сходу");
    const long = videoDescription({ title: "T", subject: null, headings: Array.from({ length: 400 }, (_, i) => `Дуже довгий заголовок слайда номер ${i}`), takeaways: [] });
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(5000);
  });

  it("keeps titles and tags valid", () => {
    expect(videoTitle("<b>Урок</b>")).toBe("bУрок/b");
    expect(videoTitle("а".repeat(150)).length).toBe(100);
    expect(videoTags("Еволюція", "Історія", 6)).toEqual(["Історія", "6 клас", "урок", "НУШ", "українською", "Еволюція"]);
  });

  it("finds the lesson of a hand-uploaded video despite case and extra words", () => {
    const lessons = [{ title: "Держави Стародавнього Сходу" }, { title: "Родина, дитинство й освіта на Стародавньому Сході" }, { title: "Форми рельєфу" }];
    expect(matchLesson("ДЕРЖАВИ СТАРОДАВНЬОГО СХОДУ", lessons)?.title).toBe("Держави Стародавнього Сходу");
    expect(matchLesson("Родина дитинство і освіта на Стародавньому Сході", lessons)?.title).toBe("Родина, дитинство й освіта на Стародавньому Сході");
    expect(matchLesson("Форми рельєфу України", lessons)?.title).toBe("Форми рельєфу");
    expect(matchLesson("Янгол Охоронець", lessons)).toBeUndefined();
  });

  it("replaces only its own descriptions written without the lesson plan", () => {
    expect(isThinAutoDescription(videoDescription({ title: "Еволюція", subject: "Історія", headings: [], takeaways: [] }))).toBe(true);
    expect(isThinAutoDescription(videoDescription({ title: "Еволюція", subject: "Історія", headings: ["Еволюція", "Дарвін"], takeaways: [] }))).toBe(false);
    expect(isThinAutoDescription("Опис, який написав тато")).toBe(false);
  });
});
