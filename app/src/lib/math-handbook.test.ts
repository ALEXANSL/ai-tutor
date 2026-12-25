import katex from "katex";
import { describe, expect, it } from "vitest";
import type { SchoolEntry } from "./eschool";
import { HANDBOOK, HANDBOOK_SECTIONS, handbookMatches, handbookStatuses, searchHandbook } from "./math-handbook";

const texts = (card: (typeof HANDBOOK)[number]) => [...card.rule, ...(card.formula ? [card.formula] : []), ...card.example, ...(card.careful ? [card.careful] : [])];
const lesson = (lessonDate: string, topic: string) => ({ source: { lessonDate, topic, cancelled: false } }) as unknown as SchoolEntry;

/** A purely numeric LaTeX expression as a number; null when it has letters or cannot be counted. */
function value(tex: string): number | null {
  const js = tex.replaceAll("{,}", ".").replace(/\|\{?(-?[\d.]+)\}?\|/g, "Math.abs($1)")
    .replace(/(\d+)\\frac\{(\d+)\}\{(\d+)\}/g, "($1+$2/$3)").replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "(($1)/($2))")
    .replaceAll("\\cdot", "*").replaceAll(":", "/").replace(/\^(\d)/g, "**$1").trim();
  if (!js || /\.\.\.|\.\(/.test(js) || /[a-zA-Z\\{}]/.test(js.replaceAll("Math.abs", ""))) return null;
  return Function(`"use strict";return (${js.replace(/(^|[-+*/(]\s*)-(\d+)/g, "$1(-$2)")})`)() as number;
}

describe("handbook cards", () => {
  it("have unique ids, known sections and at most three rule lines", () => {
    expect(new Set(HANDBOOK.map(card => card.id)).size).toBe(HANDBOOK.length);
    for (const card of HANDBOOK) {
      expect(HANDBOOK_SECTIONS.some(section => section.id === card.section)).toBe(true);
      expect(card.rule.length, card.id).toBeLessThanOrEqual(3);
      expect(card.example.length, card.id).toBeGreaterThan(0);
    }
  });
  it("every formula renders", () => {
    for (const card of HANDBOOK) for (const text of texts(card)) {
      expect((text.match(/\$/g) ?? []).length % 2, text).toBe(0);
      for (const [, tex] of text.matchAll(/\$([^$]+)\$/g)) expect(() => katex.renderToString(tex!, { throwOnError: true, strict: "ignore" }), tex).not.toThrow();
    }
  });
  it("every numeric equality and comparison is true", () => {
    let checked = 0;
    for (const card of HANDBOOK) for (const text of texts(card)) for (const [, tex] of text.matchAll(/\$([^$]+)\$/g)) {
      const parts = tex!.split(/(=|<|>)/).map(part => part.trim());
      for (let i = 1; i < parts.length; i += 2) {
        const [left, right] = [value(parts[i - 1]!), value(parts[i + 1]!)];
        if (left === null || right === null) continue;
        checked++;
        if (parts[i] === "=") expect(left, tex).toBeCloseTo(right, 9);
        else expect(parts[i] === "<" ? left < right : left > right, tex).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
  it("names no textbook, paragraph or page", () => {
    for (const card of HANDBOOK) expect(texts(card).join(" ")).not.toMatch(/§|параграф|підручник|стор\.|сторінк/iu);
  });
});

describe("matching and progress", () => {
  it.each([
    ["Площа круга. Круговий сектор. Кругові діаграми", ["disk-area", "pie-chart"]],
    ["Обернена пропорційна залежність. Відсоткове відношення двох чисел.", ["inverse", "percent-ratio"]],
    ["Відношення. Основна властивість відношення", ["ratio"]],
    ["Знаходження числа за значенням його відсотків", ["percent-whole"]],
    ["Знаходження числа за значенням його дробу", ["fraction-whole"]],
    ["Відсотки. Знаходження відсотків від числа", ["percent-of"]],
    ["Знаходження дробу від числа", ["fraction-of"]],
    ["Додавання і віднімання мішаних чисел", ["mixed"]],
    ["Додавання і віднімання дробів з різними знаменниками", ["fraction-add"]],
    ["Додавання двох чисел з різними знаками", ["add-different"]],
    ["Додавання від'ємних чисел", ["add-negative"]],
    ["Розв’язування вправ на всі дії з раціональними числами", ["signed-all"]],
    ["Розв'язування рівнянь. Основні властивості рівняння", ["equations"]],
    ["Прямокутний паралелепіпед. Куб. Розгортка прямокутного паралелепіпеда", ["cuboid"]],
    ["Об'єм прямокутного паралелепіпеда і куба. Одиниці вимірювання об'єму", ["volume"]],
    ["Поділ числа у даному відношенні", ["divide-ratio"]],
    ["Урок узагальнення і систематизації знань", []],
    ["Діагностична робота № 5", []],
  ])("%s", (topic, ids) => expect(handbookMatches(topic).map(card => card.id)).toEqual(ids));

  it("marks what is passed, current and ahead from the diary", () => {
    const status = handbookStatuses([lesson("2026-09-02", "Повторення. Координатна площина"), lesson("2026-12-07", "Відсоткові розрахунки"), lesson("2026-12-14", "Коло. Довжина кола"),
      lesson("2026-12-16", "Круг. Площа круга"), lesson("2026-12-17", "Кругові діаграми"), lesson("2026-12-21", "Урок узагальнення і систематизації знань"), lesson("2027-01-12", "Модуль числа")], "2026-12-25")!;
    expect(status["pie-chart"]).toBe("now");
    expect(status["fraction-div"]).toBe("past");
    expect(status.primes).toBe("past");
    expect(status.signed).toBe("ahead");
    expect(status.plane).toBe("ahead");
  });
  it("guesses nothing without diary topics", () => expect(handbookStatuses([lesson("2026-12-21", "Діагностична робота")], "2026-12-25")).toBeNull());
  it("finds a card by its everyday words", () => {
    expect(searchHandbook(HANDBOOK, "знижка").map(card => card.id)).toContain("percent-calc");
    expect(searchHandbook(HANDBOOK, "від'ємні").map(card => card.id)).toContain("signed");
    expect(searchHandbook(HANDBOOK, "нсд").map(card => card.id)).toEqual(["gcd-lcm"]);
    expect(searchHandbook(HANDBOOK, "")).toHaveLength(HANDBOOK.length);
  });
});
