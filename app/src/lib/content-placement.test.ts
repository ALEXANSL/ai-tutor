import { describe, expect, it } from "vitest";
import { guessSchoolSubject, isSingleLesson, studioProjectIdFromCode } from "./content-placement";

const subjects = [
  { id: "math", name: "Математика" },
  { id: "ua-lang", name: "Українська мова" },
  { id: "ua-lit", name: "Українська література" },
  { id: "world-lit", name: "Зарубіжна література" },
  { id: "en", name: "Англійська мова" },
  { id: "hist-ua", name: "Історія України" },
  { id: "hist-world", name: "Всесвітня історія" },
  { id: "nature", name: "Пізнаємо природу" },
  { id: "geo", name: "Географія" },
  { id: "it", name: "Інформатика" },
  { id: "zbd", name: "Здоров’я, безпека та добробут" },
  { id: "tech", name: "Технології" },
];

describe("guessSchoolSubject", () => {
  it("uses the subject named by the diary prep text", () => {
    expect(guessSchoolSubject(["Дроби", "Підготуй урок до шкільної теми «Дроби» з предмета «Математика» на 2026-12-10."], subjects)).toBe("math");
    expect(guessSchoolSubject(["Т. Шевченко", "з предмета «Українська література»"], subjects)).toBe("ua-lit");
  });
  it("finds a subject named in a typed idea", () => {
    expect(guessSchoolSubject(["Порівняння дробів", "Урок з математики для 6 класу"], subjects)).toBe("math");
    expect(guessSchoolSubject(["Present Simple", "Тема з англійської мови"], subjects)).toBe("en");
    expect(guessSchoolSubject(["Вулкани", "географія, 6 клас"], subjects)).toBe("geo");
  });
  it("tells Ukrainian language from Ukrainian literature", () => {
    expect(guessSchoolSubject(["Іменник", "українська мова, 6 клас"], subjects)).toBe("ua-lang");
    expect(guessSchoolSubject(["Шевченко", "урок української літератури"], subjects)).toBe("ua-lit");
  });
  it("recognises subjects a lesson rarely names by its topic words", () => {
    expect(guessSchoolSubject(["Безпека в Соціальних Мережах", "Як захистити себе в соцмережах"], subjects)).toBe("it");
    expect(guessSchoolSubject(["Здоров’я, безпека, добробут: профілактика інфекційних захворювань"], subjects)).toBe("zbd");
    expect(guessSchoolSubject(["Технології: Технологія виготовлення виробів з текстильних матеріалів"], subjects)).toBe("tech");
  });
  it("returns null when unclear or when nothing matches", () => {
    expect(guessSchoolSubject(["Як працює ШІ", "Цікавий урок про нейромережі"], subjects)).toBeNull();
    expect(guessSchoolSubject(["Міфи Греції", "історія стародавнього світу"], subjects)).toBeNull();
    expect(guessSchoolSubject(["Дроби"], [])).toBeNull();
  });
});

describe("helpers", () => {
  it("reads a project id from a per-project course code", () => {
    expect(studioProjectIdFromCode("studio_0123456789abcdef0123456789abcdef")).toBe("01234567-89ab-cdef-0123-456789abcdef");
    expect(studioProjectIdFromCode("studio_single_lessons")).toBeNull();
  });
  it("a single lesson is one requested and one planned", () => {
    expect(isSingleLesson({ request: { lessonCount: 1 }, plan: null })).toBe(true);
    expect(isSingleLesson({ request: { lessonCount: 1 }, plan: { lessons: [1, 2] } })).toBe(false);
    expect(isSingleLesson({ request: { lessonCount: 8 } })).toBe(false);
  });
});
