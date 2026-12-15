import { describe, expect, it } from "vitest";
import { isPptxName, wantsDeckAsIs } from "./own-deck";

describe("wantsDeckAsIs (D-197)", () => {
  it("reads Alex's wording as keep-the-slides", () => {
    expect(wantsDeckAsIs("не змінювати контент презентації, підготувати якісну озвучку до кожного слайду")).toBe(true);
    expect(wantsDeckAsIs("озвуч презентацію, не перероблювати, напиши текст озвучки, слайди не чіпати")).toBe(true);
    expect(wantsDeckAsIs("Озвуч мою презентацію без змін")).toBe(true);
    expect(wantsDeckAsIs("лише озвучити")).toBe(true);
  });
  it("leaves ordinary lesson requests to the AI team", () => {
    expect(wantsDeckAsIs("Зроби урок про HTML з прикладами коду")).toBe(false);
    expect(wantsDeckAsIs("Озвуч презентацію і додай більше прикладів")).toBe(false);
    expect(wantsDeckAsIs("Поясни, що змінюється в природі взимку")).toBe(false);
  });
  it("knows a PPTX by its name", () => {
    expect(isPptxName("Моя перша вебсторінка HTML.pptx")).toBe(true);
    expect(isPptxName("book.pdf")).toBe(false);
  });
});
