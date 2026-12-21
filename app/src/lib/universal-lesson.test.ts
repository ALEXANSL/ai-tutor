import { describe, expect, it } from "vitest";
import { hasSchoolLabels, universalDeckPatch, universalNarration, universalText, universalTitle } from "./universal-lesson";

describe("universal lessons (D-173)", () => {
  it("drops lesson numbers, paragraphs and pages from titles", () => {
    expect(universalTitle("Урок 1. Розвиток підлітка: які зміни є нормальними")).toBe("Розвиток підлітка: які зміни є нормальними");
    expect(universalTitle("урок №12: Давня Греція (§ 17–18)")).toBe("Давня Греція");
    expect(universalTitle("§ 24. Пропорції")).toBe("Пропорції");
    expect(universalTitle("Профілактика інфекцій (підручник §12, зошит с. 23)")).toBe("Профілактика інфекцій (підручник, зошит)");
  });
  it("drops the school's safety-briefing label from titles (Alex 2026-12-21)", () => {
    expect(universalTitle("Інструктаж з БЖД. Блог. Відеоблог")).toBe("Блог. Відеоблог");
    expect(universalTitle("Урок 5. Повторний інструктаж з безпеки життєдіяльності: Алгоритми")).toBe("Алгоритми");
    expect(universalTitle("Інструктаж з БЖД та створення презентацій")).toBe("Створення презентацій");
    expect(universalTitle("Таблиці в текстовому документі. Інструктаж з ТБ")).toBe("Таблиці в текстовому документі");
    expect(universalTitle("Інструктаж з правил безпеки в комп'ютерному класі. Файли і папки")).toBe("Файли і папки");
    expect(universalTitle("Інструктаж з БЖД в комп'ютерному класі та файли і папки")).toBe("Файли і папки");
    expect(universalTitle("Інструктаж з БЖД")).toBe("Інструктаж з БЖД");
    expect(universalTitle("Безпека в інтернеті")).toBe("Безпека в інтернеті");
  });
  it("keeps ordinary text untouched", () => {
    expect(universalTitle("Сонце — теж зоря")).toBe("Сонце — теж зоря");
    expect(universalTitle("Розвиток підлітка: які зміни є нормальними і як дбати про себе + як виконати творче домашнє завдання про профілактику інфекцій"))
      .toBe("Розвиток підлітка: які зміни є нормальними і як дбати про себе");
    expect(universalTitle("Розвиток підлітка та пояснення домашнього завдання з профілактики інфекційних захворювань")).toBe("Розвиток підлітка");
    expect(universalTitle("Домашнє завдання: як писати есе")).toBe("Домашнє завдання: як писати есе");
    expect(universalText("Через 8 хвилин світло вже на Землі")).toBe("Через 8 хвилин світло вже на Землі");
    expect(hasSchoolLabels("Скільки уроків у тебе сьогодні? 5")).toBe(false);
  });
  it("cleans on-screen text", () => {
    expect(universalText("Прочитай § 12 і с. 23")).toBe("Прочитай і");
    expect(universalText("Сторінки 68–69: правила")).toBe("правила");
  });
  it("drops narration sentences that point to the textbook", () => {
    expect(universalNarration("Відкрий параграф дванадцять. Відкрий параграф 12 у підручнику. А тепер подумай, що допомагає не захворіти!"))
      .toBe("Відкрий параграф дванадцять. А тепер подумай, що допомагає не захворіти!");
    expect(universalNarration("Звичайний текст без позначок.")).toBe("Звичайний текст без позначок.");
  });
});

describe("universalDeckPatch (D-173)", () => {
  const slide = (over: object) => ({ heading: "Думка", takeaway: "Коротко", caption: "", narration: "Голос.", visualType: "none" as const, places: [], photoQuery: "", imagePrompt: "", ...over });
  const deck = (title: string, slides: ReturnType<typeof slide>[]) => ({
    title, subjectId: "s", driveId: "", state: "ready" as const, published: true, revision: 1, error: "",
    slides: slides.map(s => ({ notes: "", narration: s.narration, ready: true })),
    generated: { href: "/x", wishes: "", plan: { slides }, pptxReady: true },
  });
  it("cleans the title slide and re-voices only it", () => {
    const d = deck("Урок 1. Розвиток підлітка", [slide({ cover: true, heading: "Урок 1. Розвиток підлітка", narration: "Тема уроку — «Урок 1. Розвиток підлітка». Почнімо!" }), slide({})]);
    const patch = universalDeckPatch(d)!;
    expect(patch.title).toBe("Розвиток підлітка");
    expect(patch.generated?.plan?.slides[0]).toMatchObject({ heading: "Розвиток підлітка", narration: "Тема уроку — «Розвиток підлітка». Почнімо!" });
    expect(patch.slides!.map(s => s.ready)).toEqual([false, true]);
    expect(patch.generated?.layoutOnly).toBe(true);
  });
  it("leaves a clean lesson alone and only renames an uploaded PowerPoint", () => {
    expect(universalDeckPatch(deck("Сонце — теж зоря", [slide({ cover: true, heading: "Сонце — теж зоря" }), slide({})]))).toBeNull();
    expect(universalDeckPatch({ ...deck("Урок_17_Хмарна_Безпека", []), generated: undefined })).toEqual({ title: "Хмарна Безпека" });
  });
});
