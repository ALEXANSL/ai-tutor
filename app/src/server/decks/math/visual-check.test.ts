import { describe, expect, it } from "vitest";
import { DRAWABLE, missingSketchFixes } from "./visual-check";

const sketch = { svg: '<circle cx="400" cy="300" r="200"/>', labels: [] };
describe("maths drawings are required (D-165)", () => {
  it("knows what can be drawn", () => {
    expect(DRAWABLE.test("Радіус круга дорівнює 3 см")).toBe(true);
    expect(DRAWABLE.test("Площа прямокутника")).toBe(true);
    expect(DRAWABLE.test("Довжина кола")).toBe(true);
    expect(DRAWABLE.test("Знайди 20 % від 150")).toBe(true);
    expect(DRAWABLE.test("Обчисли 345 + 128")).toBe(false);
    expect(DRAWABLE.test("сказати скільки")).toBe(false);
  });
  it("asks for a drawing on every problem and every slide that explains a measure", () => {
    const fixes = missingSketchFixes([
      { heading: "Задача № 812", board: [{ note: "Обчисли", tex: "2+3=5" }] },
      { heading: "Задача № 812: крок 1", board: [{ note: "1)", tex: "2+3=5" }] },
      { heading: "Радіус і діаметр", board: [{ note: "", tex: "d=2r" }] },
      { heading: "Радіус і діаметр", board: [{ note: "", tex: "d=2r" }], sketch },
      { heading: "Задача № 813", board: [], figure: "figure_03" },
      { heading: "Гачок: піца", narration: "Як поділити піцу?" },
    ], "problems");
    expect(fixes.map(f => f.slide)).toEqual([1, 3]);
  });
});
