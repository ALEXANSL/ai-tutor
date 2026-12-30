import { describe, expect, it } from "vitest";
import { checkRelation } from "./arithmetic";
import { checkAnswers, textRelations } from "./check-answers";

describe("comparisons on the board (D-180)", () => {
  it("computes fraction comparisons", () => {
    expect(checkRelation("\\frac{3}{8}<\\frac{3}{4}")?.ok).toBe(true);
    expect(checkRelation("\\frac{3}{8}>\\frac{3}{4}")?.ok).toBe(false);
    expect(checkRelation("\\frac{1}{2}=\\frac{2}{4}<\\frac{3}{4}")?.ok).toBe(true);
    expect(checkRelation("\\frac{5}{7}\\gt\\frac{5}{9}")?.ok).toBe(true);
    expect(checkRelation("\\frac{2}{3}\\leq\\frac{4}{6}")?.ok).toBe(true);
    expect(checkRelation("0{,}5\\neq\\frac{1}{2}")?.ok).toBe(false);
  });
  it("still skips letters", () => {
    expect(checkRelation("\\frac{a}{b}<\\frac{a}{c}")).toBeNull();
    expect(checkRelation("\\left(\\frac{1}{2}\\right)<1")?.ok).toBe(true);
  });
});

describe("textRelations / checkAnswers (D-180)", () => {
  it("finds equalities and comparisons in slide text", () => {
    // D-265: "21 980" is one number, not 21.
    expect(checkAnswers([{ takeaway: "219,8 · 100 = 21 980 см ≈ 219,8 м — так рахує спідометр!" }])).toEqual([]);
    expect(checkAnswers([{ takeaway: "219,8 · 100 = 21 890 см" }])).toHaveLength(1);
    expect(checkAnswers([{ takeaway: "1 125/200 = 1,625" }, { takeaway: "21 980 / 2 = 10 990" }])).toEqual([]);
    expect(textRelations("Отже, 3/8 < 3/4, бо восьма частина менша.")).toEqual(["3/8 < 3/4"]);
    expect(textRelations("0,5 = 1/2.")).toEqual(["0,5 = 1/2"]);
    expect(textRelations("Числа 2, 3 і 4")).toEqual([]);
    expect(textRelations("1 1/2 = 3/2")).toEqual([]);
    expect(textRelations("50 000 · 0,08 = 4000")).toEqual(["50000 · 0,08 = 4000"]);
  });
  it("flags wrong numbers on the board and in the text, never right ones", () => {
    const fixes = checkAnswers([
      { takeaway: "3/8 < 3/4", board: [{ tex: "\\frac{3}{8}<\\frac{6}{8}" }] },
      { takeaway: "Більший той, у кого 5/7 > 5/6", board: [] },
      { screen: "2 · 6 = 13", board: [{ tex: "7\\cdot 8=54" }] },
    ]);
    expect(fixes.map(f => f.slide)).toEqual([3, 2, 3]);
  });
});
