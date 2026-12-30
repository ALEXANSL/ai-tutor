import { expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { buildLessonPptx } from "../design";
import { cleanSketchSvg, renderSketch, sketchProblems } from "./sketch";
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

const lineFigure = { kind: "number_line" as const, title: "", min: "−5", max: "2", step: "1", items: [{ as: "point" as const, label: "", value: "−3", to: "", color: "blue" as const }, { as: "point" as const, label: "", value: "−2", to: "", color: "orange" as const }] };

it("D-266: draws exact figures from numbers and crops a small hand-made drawing", async () => {
  const drawn = await renderSketch({ svg: "", labels: [], figures: [lineFigure] });
  const at = (name: string) => drawn!.labels.find(l => l.name === name)!;
  expect(at("−3").x).toBeLessThan(at("−2").x);
  expect(at("−2").x - at("−3").x).toBeCloseTo(at("1").x - at("0").x, 2);
  // A thin strip in an empty 800×600 field is shown as a strip.
  const strip = await renderSketch({ svg: '<line x1="100" y1="300" x2="700" y2="300" stroke="#222" stroke-width="5"/>', labels: [{ text: "A", x: 400, y: 340 }] });
  expect(strip!.ratio).toBeGreaterThan(1.9);
});

it("D-266: finds numbers that stand out of place on a hand-made scale, and figures that cannot be drawn", () => {
  const axis = (xs: [string, number][]) => ({ svg: '<line x1="50" y1="300" x2="750" y2="300" stroke="#222"/>', labels: xs.map(([text, x]) => ({ text, x, y: 340 })) });
  expect(sketchProblems(axis([["−2", 200], ["−1", 300], ["0", 400], ["1", 500]]))).toBeUndefined();
  expect(sketchProblems(axis([["−2", 200], ["−1", 300], ["0", 400], ["3", 500]]))?.problem).toContain("Шкала");
  expect(sketchProblems({ svg: "", labels: [], figures: [lineFigure] })).toBeUndefined();
  expect(sketchProblems({ svg: "", labels: [], figures: [{ ...lineFigure, items: [{ ...lineFigure.items[0]!, value: "десь тут" }] }] })?.problem).toContain("не число");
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
