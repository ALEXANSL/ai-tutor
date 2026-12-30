import { expect, it } from "vitest";
import { cleanReadingSlides, hasServiceText, onlyCuts, readableMaterial } from "./service-text";

const block = (title: string, text: string) => `${title}\nТекст на екрані:\n${text}\n\nТекст озвучення:\n${text}`;

it("keeps one copy of every block and no labels or page headings", () => {
  const material = [block("Сапієнси. Володимир Арєнєв. Сапієнси — сторінка 162", "Він довго дивився на небо.\n\nПотім пішов додому сам."), block("Сапієнси. Володимир Арєнєв. Сапієнси — сторінка 163", "Уранці прийшов лист від далекого друга.")].join("\n\n");
  const text = readableMaterial(material);
  expect(text).toBe("Він довго дивився на небо.\n\nПотім пішов додому сам.\n\nУранці прийшов лист від далекого друга.");
  expect(readableMaterial("Звичайний текст — без позначок.")).toBe("Звичайний текст — без позначок.");
});

it("keeps a block without labels that follows a labelled one", () => {
  expect(readableMaterial(`${block("Автор", "Письменник народився в маленькому місті.")}\n\nЗвичайний абзац після нього.`)).toContain("Звичайний абзац після нього.");
});

it("cleans saved reading slides and drops the repeated one", () => {
  const slides = [
    { narration: "Вступ." }, { reading: true, narration: "Текст на екрані: Він довго дивився на вечірнє небо. Потім пішов." },
    { reading: true, narration: "Текст озвучення: Він довго дивився на вечірнє небо." }, { reading: true, narration: "Сапієнси. Володимир Арєнєв. Сапієнси — сторінка 163 Уранці прийшов лист від друга." },
  ];
  expect(cleanReadingSlides(slides).map(s => s.narration)).toEqual(["Вступ.", "Він довго дивився на вечірнє небо. Потім пішов.", "Уранці прийшов лист від друга."]);
  const clean = [{ reading: true, narration: "Ой, зимо, зимо, не морозь мене. Ой, зимо, зимо, не морозь мене." }];
  expect(cleanReadingSlides(clean)).toBe(clean);
});

it("recognises labels and lets the author's text only be cut", () => {
  expect(hasServiceText("Текст озвучення: Добрий день")).toBe(true);
  expect(hasServiceText("Текст пісні простий.")).toBe(false);
  expect(onlyCuts("Перше речення. Друге речення.", "Друге речення.")).toBe(true);
  expect(onlyCuts("Перше речення. Друге речення.", "Друге коротке речення.")).toBe(false);
  expect(onlyCuts("Перше речення.", "Перше речення.")).toBe(false);
});
