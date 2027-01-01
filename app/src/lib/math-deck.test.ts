import { describe, expect, it } from "vitest";
import { isMathSubject, editedMathOutlineSchema, mathScriptSchema, parseProblemNumbers } from "./math-deck";
import { scriptSchema } from "./deck-team";
import { editedOutlineSchema } from "./lesson-slide-plan";
import { splitCyrillic } from "@/server/decks/math/board-text";

describe("maths modules (D-159)", () => {
  it("reads problem numbers the way a parent writes them", () => {
    expect(parseProblemNumbers("131–134, 140")).toEqual(["131", "132", "133", "134", "140"]);
    expect(parseProblemNumbers("№ 107 - 109; 120.1")).toEqual(["107", "108", "109", "120.1"]);
    expect(() => parseProblemNumbers("сто")).toThrow(/Не розумію/);
    expect(() => parseProblemNumbers("10-90")).toThrow(/діапазон/);
  });
  it("keeps the picture order in every answer form of the author and the editor (D-268)", () => {
    for (const schema of [mathScriptSchema, editedMathOutlineSchema, scriptSchema, editedOutlineSchema]) expect(Object.keys(schema.shape.slides.element.shape)).toContain("mustShow");
  });
  it("knows maths subjects", () => {
    expect(isMathSubject("Математика")).toBe(true);
    expect(isMathSubject("Алгебра")).toBe(true);
    expect(isMathSubject("Історія України")).toBe(false);
  });
  it("moves Cyrillic out of formulas", () => {
    expect(splitCyrillic("50\\,000+4000=54\\,000\\ \\text{(грн)}")).toEqual({ tex: "50\\,000+4000=54\\,000", words: "(грн)" });
    expect(splitCyrillic("S=a\\cdot b")).toEqual({ tex: "S=a\\cdot b", words: "" });
    expect(splitCyrillic("12 см")).toEqual({ tex: "12", words: "см" });
  });
});
