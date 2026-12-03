import { describe, expect, it } from "vitest";
import { subjectBrand } from "./subject-brand";

describe("subjectBrand", () => {
  it("maps school subjects to the brand book colours", () => {
    expect(subjectBrand("Математика")).toEqual({ icon: "math", color: "#3BA9FF" });
    expect(subjectBrand("Українська мова")).toEqual({ icon: "ukrLang", color: "#F2A900" });
    expect(subjectBrand("Українська література")).toEqual({ icon: "ukrLit", color: "#FF7A50" });
    expect(subjectBrand("Зарубіжна література")).toEqual({ icon: "worldLit", color: "#7C6CF0" });
    expect(subjectBrand("Історія України")).toEqual({ icon: "history", color: "#C0662E" });
    expect(subjectBrand("Географія")).toEqual({ icon: "geography", color: "#22A66E" });
    expect(subjectBrand("Англійська мова")).toEqual({ icon: "english", color: "#E5487D" });
    expect(subjectBrand("Німецька мова")).toEqual({ icon: "german", color: "#1FA89B" });
  });
  it("falls back to a book in coral", () => {
    expect(subjectBrand("Шахи")).toEqual({ icon: "book", color: "#FF7A50" });
    expect(subjectBrand(null)).toEqual({ icon: "book", color: "#FF7A50" });
  });
});
