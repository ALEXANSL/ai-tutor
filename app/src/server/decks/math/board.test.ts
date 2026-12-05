import { expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import sharp from "sharp";
import { buildLessonPptx } from "../design";
import { speakerNotes } from "../notes";
import type { LessonSlidePlan } from "@/lib/lesson-slide-plan";

type Slide = LessonSlidePlan["slides"][number];
const base = { takeaway: "", caption: "", photoQuery: "", imagePrompt: "", narration: "Голос.", visualType: "none" as const, visual: { kind: "none" as const } };
export const sampleBoards: Slide[] = [
  { ...base, heading: "Задача № 131", board: [{ note: "Банк виплачує 8 % річних. Вклад — 50 000 грн.", tex: "" }, { note: "Скільки буде на рахунку через рік?", tex: "" }] },
  { ...base, heading: "Крок 1. Скільки дасть банк?", board: [{ note: "Розв’язання", tex: "" }, { note: "1)", tex: "8\\% = 0{,}08" }, { note: "2)", tex: "50\\,000\\cdot 0{,}08=4000\\ \\text{(грн)}" }] },
  { ...base, heading: "Крок 2. Разом на рахунку", board: [{ note: "Розв’язання", tex: "" }, { note: "1)", tex: "8\\% = 0{,}08" }, { note: "2)", tex: "50\\,000\\cdot 0{,}08=4000\\ \\text{(грн)}" }, { note: "3)", tex: "50\\,000+4000=54\\,000\\ \\text{(грн)}" }, { note: "Відповідь: 54 000 грн.", tex: "" }] },
  { ...base, heading: "Додаємо дроби: спільний знаменник", board: [{ note: "", tex: "\\frac{3}{4}+\\frac{1}{6}=\\frac{3\\cdot 3}{12}+\\frac{1\\cdot 2}{12}=\\frac{9}{12}+\\frac{2}{12}=\\frac{11}{12}" }, { note: "Мішане число:", tex: "2\\frac{1}{3}+1\\frac{1}{2}=3\\frac{5}{6}" }] },
  { ...base, heading: "Як думаєш, де помилка?", board: [{ note: "Учень написав:", tex: "\\frac{1}{2}+\\frac{1}{3}=\\frac{2}{5}" }, { note: "Подумай секунду…", tex: "" }] },
];

it("draws a maths board as a notebook page with rendered formulas and no Cyrillic inside them (D-157)", async () => {
  const figure = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#E7D4B5" } }).jpeg().toBuffer();
  const slides: Slide[] = [...sampleBoards, { ...sampleBoards[0]!, heading: "Задача № 107", figure: "figure_03", caption: "Малюнок 3", visualType: "photo", visual: { kind: "photo", path: "f.webp", credit: "Рисунок з підручника" } }];
  const bytes = await buildLessonPptx("Відсотки", { slides }, [undefined, undefined, undefined, undefined, undefined, figure], { subject: "Математика" });
  if (process.env.BOARD_PREVIEW) writeFileSync(process.env.BOARD_PREVIEW, bytes);
  const xml = (n: number) => strFromU8(unzipSync(bytes)[`ppt/slides/slide${n}.xml`]!);
  expect(xml(1)).toContain("Сторінка зошита");
  expect(xml(2).match(/<p:pic>/g)!.length).toBeGreaterThanOrEqual(3); // sheet + two formulas
  expect(xml(3)).toContain("Відповідь: 54 000 грн.");
  expect(xml(3)).toContain("(грн)"); // the unit moved out of the formula into slide text
  expect(xml(6)).toContain("Малюнок 3");
  expect(speakerNotes(bytes)).toHaveLength(6);
}, 30000);
