import { expect, it } from "vitest";
import { solutionFixes } from "./solution-check";

const calculation = { note: "1)", tex: "40:4=10" };
const answer = { note: "Відповідь:", tex: "10" };
const example = { heading: "Задача 1", board: [calculation, answer] };
const eight = Array.from({ length: 8 }, (_, i) => ({ ...example, heading: "Задача " + (i + 1) }));
const math = { format: "problems" as const, problems: eight.map((_, i) => String(i + 131)) };

it("counts distinct problems, even if the first heading repeats", () => {
  expect(solutionFixes(eight, math)).toEqual([]);
  expect(solutionFixes([example, ...eight.slice(0, 7)], math)[0]?.problem).toContain("7 з 8");
});
it("checks each block, including the final problem and its continuation", () => {
  const slides = [...eight.slice(0, 7), { heading: "Задача 8", board: [calculation, { ...answer, tex: "" }] }];
  expect(solutionFixes(slides, math)).toMatchObject([{ slide: 8, problem: expect.stringContaining("без видимої відповіді") }]);
  expect(solutionFixes([...slides, { heading: "Відповідь", board: [{ note: "10 кг", tex: "" }] }], math)).toEqual([]);
});
it("ignores rows lost during rendering and crossed-out calculations", () => {
  const board = [calculation, ...Array(5).fill({ note: "Крок", tex: "" }), answer];
  expect(solutionFixes([{ ...example, board }], { format: "problems" })).toHaveLength(1);
  expect(solutionFixes([{ board: [{ note: "", tex: "\\cancel{2=3}" }] }], { format: "theory" })).toHaveLength(1);
});
it.each(["theory", "summary"] as const)("requires a visible example for %s", format => {
  expect(solutionFixes([{ narration: "40:4=10" }], { format })).toHaveLength(1);
  expect(solutionFixes([example], { format })).toEqual([]);
});
it("flags skipped steps and does not count a given as the calculation", () => {
  const board = [calculation, { note: "3)", tex: "10+1=11" }, answer];
  expect(solutionFixes([{ ...example, board }], { format: "problems" })[0]?.problem).toContain("без кроку 2");
  const given = { note: "Дано:", tex: "x=10" };
  expect(solutionFixes([{ ...example, board: [given, answer] }], { format: "problems" })).toHaveLength(1);
});
it.each([
  ["construction", [{ note: "1) Позначаємо центр O", tex: "" }, { note: "2) Проводимо коло", tex: "" }, { note: "Відповідь: коло побудовано", tex: "" }]],
  ["divisibility", [{ note: "сума цифр", tex: "123 \\vdots 3" }, { note: "Відповідь: так", tex: "" }]],
  ["parallel lines", [{ note: "", tex: "a \\parallel b" }, { note: "Відповідь: паралельні", tex: "" }]],
  ["answer inside a line", [calculation, { note: "Отже, відповідь: 10", tex: "" }]],
  ["answer typed in LaTeX", [calculation, { note: "", tex: "\\text{Відповідь: } 10" }]],
  ["answer on the next line", [calculation, { note: "Відповідь:", tex: "" }, { note: "", tex: "10" }]],
])("accepts a complete solution: %s", (_name, board) => {
  expect(solutionFixes([{ heading: "Задача 1", board }], { format: "problems" })).toEqual([]);
  expect(solutionFixes([{ heading: "Перша задача: піца", board }], { format: "problems" })).toEqual([]);
});
it("asks a theory lesson for an example, not for a bare rule", () => {
  for (const tex of ["d=2r", "S=\\pi r^2", "a^2=b^2"]) expect(solutionFixes([{ heading: "Згадаймо", board: [{ note: "", tex }] }], { format: "theory" })).toHaveLength(1);
  const drawn = [{ note: "Проводимо радіус OA", tex: "" }, { note: "Точка B лежить на колі", tex: "" }];
  expect(solutionFixes([{ heading: "Приклад 1", board: drawn }], { format: "theory" })).toEqual([]);
});
it("sends a missing answer to the last slide of that problem", () => {
  expect(solutionFixes([{ heading: "Задача 1", board: [calculation] }, { heading: "Крок 2", board: [calculation] }], { format: "problems" })).toMatchObject([{ slide: 2 }]);
});
it.each([
  ["a bare label before the check", [calculation, { note: "Відповідь:", tex: "" }, { note: "Перевірка:", tex: "10\\cdot 4=40" }]],
  ["a task instead of the result", [calculation, { note: "Відповідь", tex: "" }, { note: "Сформулюй відповідь самостійно", tex: "" }]],
])("still misses the answer: %s", (_name, board) => {
  expect(solutionFixes([{ heading: "Задача 1", board }], { format: "problems" })[0]?.problem).toContain("без видимої відповіді");
});
it.each(["a=10", "b=3{,}5\\text{ см}", "\\alpha=60^\\circ", "a=10,\\ b=4", "a=10, b=4"])("does not take the given value %s for an action", tex => {
  const board = [{ note: "Довжина:", tex }, { note: "Відповідь: 28 см", tex: "" }];
  const problems = solutionFixes([{ heading: "Задача 1", board }], { format: "problems" }).map(f => f.problem).join();
  expect(problems).toContain("без обчислень");
});
it.each(["P=2\\cdot(10+4)=28", "r=d:2", "x=12:3", "10>4"])("takes %s for an action", tex => {
  expect(solutionFixes([{ heading: "Задача 1", board: [{ note: "", tex }, answer] }], { format: "problems" })).toEqual([]);
});
