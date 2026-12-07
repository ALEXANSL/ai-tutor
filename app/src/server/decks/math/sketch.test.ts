import { expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { buildLessonPptx } from "../design";
import { cleanSketchSvg } from "./sketch";
import type { LessonSlidePlan } from "@/lib/lesson-slide-plan";

type Slide = LessonSlidePlan["slides"][number];
const base = { takeaway: "", caption: "", photoQuery: "", imagePrompt: "", narration: "Голос.", visualType: "none" as const, visual: { kind: "none" as const } };
const circle = {
  svg: '<circle cx="400" cy="300" r="220" stroke="#2B2A28" stroke-width="6"/><circle cx="400" cy="300" r="7" fill="#2B2A28"/><line x1="400" y1="300" x2="620" y2="300" stroke="#FF7A50" stroke-width="8"/><line x1="180" y1="300" x2="400" y2="300" stroke="#3BA9FF" stroke-width="8" stroke-dasharray="14 10"/><script>alert(1)</script><text x="1" y="1">x</text>',
  labels: [{ text: "O", x: 385, y: 335 }, { text: "r = 3 см", x: 510, y: 265 }, { text: "d = 6 см", x: 290, y: 335 }],
};
const rect = { svg: '<rect x="120" y="150" width="560" height="320" fill="#FFC53D" fill-opacity="0.45" stroke="#2B2A28" stroke-width="6"/>', labels: [{ text: "a = 7 см", x: 400, y: 115 }, { text: "b = 4 см", x: 740, y: 310 }, { text: "S = ?", x: 400, y: 310 }] };

it("keeps only drawing shapes in a sketch", () => {
  const clean = cleanSketchSvg(circle.svg);
  expect(clean).toContain("<circle"); expect(clean).toContain("stroke-dasharray");
  expect(clean).not.toContain("script"); expect(clean).not.toContain("<text");
  expect(cleanSketchSvg('<text x="1">Привіт</text>')).toBe("");
  expect(cleanSketchSvg('<rect fill="url(javascript:x)" width="10" height="10"/>')).toBe('<rect width="10" height="10"/>');
});

it("draws a code sketch beside the board and as the picture of a slide without a board (D-165)", async () => {
  const slides: Slide[] = [
    { ...base, heading: "Радіус і діаметр", board: [{ note: "Діаметр — два радіуси:", tex: "d=2r" }, { note: "", tex: "d=2\\cdot 3=6" }, { note: "Відповідь: 6 см.", tex: "" }], sketch: circle },
    { ...base, heading: "Що таке площа?", takeaway: "Площа — скільки місця займає фігура.", sketch: rect },
  ];
  const bytes = await buildLessonPptx("Круг і коло", { slides }, [], { subject: "Математика" });
  if (process.env.SKETCH_PREVIEW) writeFileSync(process.env.SKETCH_PREVIEW, bytes);
  const xml = (n: number) => strFromU8(unzipSync(bytes)[`ppt/slides/slide${n}.xml`]!);
  expect(xml(1)).toContain("r = 3 см"); expect(xml(1)).toContain("Сторінка зошита");
  expect(xml(2)).toContain("S = ?"); expect(xml(2)).toContain("<p:pic>");
}, 30000);
