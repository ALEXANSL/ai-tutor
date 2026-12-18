import { expect, it } from "vitest";
import { chunkReading, extractReadings, placeReadings, readingsForDeck } from "./readings";

const material = `Мета уроку: познайомитися з твором.

Уривок із підручника:
«Була собі   Котигорошко. Він ріс не по днях, а по годинах!
Одного разу він сказав: — Мамо, я піду шукати братів.»

Питання до тексту.`;

it("copies a marked passage verbatim from the material, whatever the model's spacing or quotes", () => {
  const [reading] = extractReadings(material, [{ title: "Котигорошко", startsWith: "Була собі Котигорошко. Він", endsWith: "піду шукати братів.", scene: "хлопчик у полі" }]);
  expect(reading!.text).toBe(`Була собі   Котигорошко. Він ріс не по днях, а по годинах!
Одного разу він сказав: — Мамо, я піду шукати братів.`);
});

it("drops passages that are not in the material (no invented quotes)", () => {
  expect(extractReadings(material, [{ title: "x", startsWith: "Цього речення немає в тексті", endsWith: "кінець тексту", scene: "" }])).toEqual([]);
});

it("splits a long passage at sentence ends and keeps every word", () => {
  const text = Array.from({ length: 30 }, (_, i) => `Речення номер ${i} має кілька слів тут.`).join(" ");
  const parts = chunkReading(text, 40);
  expect(parts.length).toBeGreaterThan(3);
  expect(parts.join(" ")).toBe(text);
  expect(parts.every(part => part.endsWith("."))).toBe(true);
});

it("puts the full passage where the teacher placed the marker, and unplaced ones after the opening", () => {
  const readings = [{ title: "Перший", scene: "ліс", text: "Раз. Два. Три." }, { title: "Другий", scene: "море", text: "Хвиля. Вітер." }];
  const slides = [
    { heading: "Гачок", takeaway: "t", screen: "s", narration: "Привіт!" },
    { heading: "Читаємо", takeaway: "t", screen: "ліс", narration: "Послухай: [[уривок 1]] Що ти відчув?" },
  ];
  const { slides: out, verbatim } = placeReadings(slides, readings);
  expect(out.map(s => s.narration)).toEqual(["Привіт!", "Тепер послухай уривок твору і зверни увагу, що відчувають герої. Хвиля. Вітер.", "Послухай: Раз. Два. Три. Що ти відчув?"]);
  expect(verbatim).toEqual([false, true, true]);
});

it("D-222: adult course decks read no passages; other decks keep only their own language", () => {
  const en = { title: "Book", scene: "", text: "Imagine having someone by your side who can help you write a letter." };
  const uk = { title: "Казка", scene: "", text: "Жила собі лисичка в лісі, і була вона дуже хитра." };
  expect(readingsForDeck([en, uk], { audience: "adult" })).toEqual([]);
  expect(readingsForDeck([en, uk])).toEqual([uk]);
  expect(readingsForDeck([en, uk], { language: "en" })).toEqual([en]);
});
