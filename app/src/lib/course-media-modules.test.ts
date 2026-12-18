import { describe, expect, it } from "vitest";
import { captionModule, moduleMedia, COURSE_MEDIA_MAX } from "./course-media";

describe("D-220 module screenshots", () => {
  const media = [
    { caption: "Модуль 2. ChatGPT ставить уточнювальні запитання" },
    { caption: "Модуль 18: «без води»" },
    { caption: "Module 2 — follow-up questions" },
    { caption: "Загальний вигляд інтерфейсу" },
  ];
  it("reads the module number at the start of a caption", () => {
    expect(captionModule("Модуль 12. Документ")).toBe(12);
    expect(captionModule("модуль 3 — меню")).toBe(3);
    expect(captionModule("Як це зробити в модулі 3")).toBeNull();
  });
  it("gives a module only its own and the course-wide shots", () => {
    expect(moduleMedia(media, 1).map(m => m.caption)).toEqual([media[0]!.caption, media[2]!.caption, media[3]!.caption]);
    expect(moduleMedia(media, 17).map(m => m.caption)).toEqual([media[1]!.caption, media[3]!.caption]);
    expect(moduleMedia(media, 5)).toEqual([media[3]]);
    expect(moduleMedia(undefined, 0)).toEqual([]);
  });
  it("allows enough shots for a big course", () => expect(COURSE_MEDIA_MAX).toBe(60));
});
