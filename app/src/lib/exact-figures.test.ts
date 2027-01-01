import { describe, expect, it } from "vitest";
import { drawFigures, figureNumber, figureText, type ExactFigure } from "./exact-figures";

const item = (value: string, extra: Partial<ExactFigure["items"][number]> = {}): ExactFigure["items"][number] => ({ as: "point", label: "", value, to: "", color: "orange", ...extra });
const figure = (kind: ExactFigure["kind"], items: ExactFigure["items"], extra: Partial<ExactFigure> = {}): ExactFigure => ({ kind, title: "", min: "", max: "", step: "", items, ...extra });

describe("exact figures (D-266)", () => {
  it("reads numbers the way a lesson writes them", () => {
    expect(figureNumber("−3,5")).toBe(-3.5);
    expect(figureNumber("3/4")).toBe(0.75);
    expect(figureNumber("−1 1/2")).toBe(-1.5);
    expect(figureNumber("50 000 грн")).toBe(50000);
    expect(figureNumber("20 %")).toBe(20);
    expect(figureNumber("ранок")).toBeUndefined();
    expect(figureText(-2.5)).toBe("−2,5");
  });
  it("puts every number of a line exactly at its place", () => {
    const { labels, problems } = drawFigures([figure("number_line", [item("−3"), item("−2"), item("−3", { as: "segment", to: "0", label: "3 одиниці" })], { min: "−5", max: "2", step: "1" })]);
    expect(problems).toEqual([]);
    const ticks = labels.filter(l => l.tick).map(l => ({ v: figureNumber(l.text)!, x: l.x })).sort((a, b) => a.v - b.v);
    expect(ticks.map(t => t.v)).toEqual([-5, -4, -3, -2, -1, 0, 1, 2]);
    const unit = ticks[1]!.x - ticks[0]!.x;
    for (const t of ticks) expect(t.x).toBeCloseTo(ticks[0]!.x + (t.v + 5) * unit, 0);
  });
  it("widens a scale that does not hold its numbers", () => {
    const { labels, problems } = drawFigures([figure("number_line", [item("−7")], { min: "−2", max: "2", step: "1" })]);
    expect(problems).toEqual([]);
    expect(labels.some(l => l.text === "−7")).toBe(true);
  });
  it("draws every kind inside its box", () => {
    const part = (value: string, label = "", to = "") => item(value, { as: "part", label, to });
    const all: ExactFigure[] = [
      figure("thermometer", [item("−3", { label: "ранок" }), item("−7", { label: "ніч" })], { min: "−10", max: "5" }),
      figure("parts", [part("1200", "1200 грн", "Стара ціна"), part("900", "900 грн", "Нова ціна"), part("300", "−300 грн", "Нова ціна")]),
      figure("circle", [item("", { as: "radius", label: "r = 5 см" }), item("", { as: "diameter", label: "d = 10 см" }), item("", { as: "center", label: "O" })]),
      figure("disc", [part("90", "90°")]),
      figure("pie", [part("25 %", "сон"), part("75 %", "решта")]),
      figure("rectangle", [part("7", "7 см"), part("4", "4 см")], { step: "1" }),
      figure("grid", [part("20", "20 %")], { max: "100", step: "10" }),
      figure("plane", [item("2", { to: "3", label: "A" })]),
      figure("angle", [part("60", "60°")]),
      figure("triangle", [part("5", "5"), part("4", "4"), part("3", "3")]),
      figure("cuboid", [part("5", "5 см"), part("3", "3 см"), part("2", "2 см")]),
      figure("sets", [part("1; 7", "Натуральні"), part("0; −7", "Цілі")]),
    ];
    for (const one of all) {
      const drawn = drawFigures([one]);
      expect(drawn.problems, one.kind).toEqual([]);
      expect(drawn.svg, one.kind).not.toMatch(/NaN|undefined|Infinity/);
      for (const l of drawn.labels) { expect(l.x, one.kind).toBeGreaterThanOrEqual(0); expect(l.x, one.kind).toBeLessThanOrEqual(drawn.width); expect(l.y, one.kind).toBeGreaterThanOrEqual(0); expect(l.y, one.kind).toBeLessThanOrEqual(drawn.height); }
    }
  });
  it("keeps the point of «x > 0» empty and names the ray over the ray, not over its start", () => {
    const ray = item("0", { label: "додатні", as: "ray_right" }), open = item("0", { as: "open_point" });
    const drawn = drawFigures([figure("number_line", [open, ray], { min: "−4", max: "4", step: "1" })]);
    const zero = drawn.labels.find(l => l.text === "0")!, name = drawn.labels.find(l => l.text === "додатні")!;
    const two = drawn.labels.find(l => l.text === "2")!;
    expect(name.x).toBeGreaterThan(zero.x + (two.x - zero.x) / 2);
    expect(drawn.svg.match(/<circle/gu)).toHaveLength(1);
    expect(drawFigures([figure("number_line", [ray], { min: "−4", max: "4", step: "1" })]).svg.match(/<circle/gu)).toHaveLength(1);
  });
  it("names the points of a jump under the line, so nothing covers the arrow, and draws its head straight", () => {
    const drawn = drawFigures([{ kind: "number_line", title: "", min: "-6", max: "1", step: "1", items: [item("-2", { label: "старт" }), item("-2", { to: "-5", label: "−3", as: "jump" }), item("-5", { label: "фініш" })] }]);
    const tick = drawn.labels.find(l => l.text === "−2")!;
    for (const name of ["старт", "фініш"]) expect(drawn.labels.find(l => l.text === name)!.y).toBeGreaterThan(tick.y + 40);
    const head = [...drawn.svg.matchAll(/<polygon points="([^"]+)"/gu)].at(-1)![1]!.split(" ").map(p => p.split(",").map(Number) as [number, number]);
    const side = (p: [number, number]) => Math.hypot(p[0] - head[0]![0], p[1] - head[0]![1]);
    expect(side(head[1]!)).toBeCloseTo(side(head[2]!), 0);
  });
  it("does not draw an empty third part for a rounded edge of the scale", () => {
    const bar = (max: string, title = "") => drawFigures([{ kind: "parts", title, min: "", max, step: "", items: [item("5,6", { label: "5,6", as: "part" }), item("2,9", { label: "2,9", as: "part" })] }]).svg.match(/<rect/gu)!.length;
    expect(bar("9")).toBe(2);
    expect(bar("9", "Шлях 9 км")).toBe(3);
    expect(bar("20")).toBe(3);
  });
  it("says what is wrong with data it cannot draw", () => {
    expect(drawFigures([figure("triangle", [item("1"), item("1"), item("9")])]).problems).toHaveLength(1);
    expect(drawFigures([figure("grid", [item("120")], { max: "100" })]).problems[0]).toContain("більше");
    expect(drawFigures([figure("number_line", [item("abc")])]).problems[0]).toContain("не число");
  });

  it("does not draw parts, sectors or cells whose numbers would silently mean something else", () => {
    const part = (value: string, label = "а") => ({ as: "part" as const, label, value, to: "", color: "blue" as const });
    const problem = (f: ExactFigure) => drawFigures([f]).problems[0] ?? "";
    expect(problem(figure("pie", [part("25 %"), part("30 %")]))).toContain("55");
    expect(problem(figure("pie", [part("25 %"), part("270°")]))).toContain("різних одиницях");
    expect(problem(figure("pie", [part("25 %"), part("75 %")]))).toBe("");
    expect(problem(figure("pie", [part("8"), part("16")]))).toBe("");
    expect(problem(figure("disc", [part("1/4")]))).toContain("градуси");
    expect(problem(figure("grid", [part("1/4")], { max: "20" }))).toContain("5");
    expect(problem(figure("parts", [part("900", ""), part("300", "")]))).toContain("без підписів");
  });
  it("keeps the origin on a coordinate plane whatever range was asked for", () => {
    const drawn = drawFigures([figure("plane", [{ as: "point", label: "A", value: "3", to: "4", color: "orange" }], { min: "2", max: "5", step: "1" })]);
    expect(drawn.labels.filter(l => l.tick).map(l => l.text)).toEqual(expect.arrayContaining(["0", "1", "5"]));
  });
});
