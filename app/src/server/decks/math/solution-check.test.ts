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
