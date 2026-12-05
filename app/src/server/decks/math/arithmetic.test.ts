import { describe, expect, it } from "vitest";
import { boardArithmeticFixes, checkEquality } from "./arithmetic";

describe("checkEquality (D-159)", () => {
  it("accepts correct school arithmetic", () => {
    expect(checkEquality("\\frac{3}{4}+\\frac{1}{6}=\\frac{9}{12}+\\frac{2}{12}=\\frac{11}{12}")?.ok).toBe(true);
    expect(checkEquality("50\\,000\\cdot 0{,}08=4000")?.ok).toBe(true);
    expect(checkEquality("\\left(50000\\cdot 1{,}08\\right)\\cdot 1{,}08=58320")?.ok).toBe(true);
    expect(checkEquality("2\\frac{1}{3}+1\\frac{2}{3}=4")?.ok).toBe(true);
    expect(checkEquality("84 : 7 = 12")?.ok).toBe(true);
    expect(checkEquality("2^{3}\\cdot 5=40")?.ok).toBe(true);
    expect(checkEquality("-3+5=2")?.ok).toBe(true);
    expect(checkEquality("\\dfrac{12\\cdot 5}{3}=20")?.ok).toBe(true);
  });
  it("finds a wrong result", () => {
    expect(checkEquality("\\frac{3}{4}+\\frac{1}{6}=\\frac{4}{10}")?.ok).toBe(false);
    expect(checkEquality("54\\,000+4320=58\\,230")?.ok).toBe(false);
  });
  it("skips what it cannot check", () => {
    expect(checkEquality("x=\\frac{12\\cdot 5}{3}")).toBeNull();
    expect(checkEquality("8\\%")).toBeNull();
    expect(checkEquality("\\frac{1}{3}\\approx 0{,}33")).toBeNull();
    expect(checkEquality("20\\ \\text{грн}")).toBeNull();
    expect(checkEquality("\\frac{3}{4}")).toBeNull();
  });
  it("turns wrong lines into editor fixes", () => {
    const fixes = boardArithmeticFixes([{ board: [{ tex: "2+2=4" }] }, { board: [{ tex: "7\\cdot 8=54" }] }]);
    expect(fixes).toHaveLength(1);
    expect(fixes[0]!.slide).toBe(2);
  });
});
