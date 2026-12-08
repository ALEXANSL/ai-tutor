import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { relevantCommonsFile } from "./design";

describe("relevantCommonsFile (D-172)", () => {
  it("keeps a file named after the searched object", () => {
    expect(relevantCommonsFile("Great Pyramid of Giza", "Kheops-Pyramid.jpg")).toBe(true);
    expect(relevantCommonsFile("Bust of Pericles", "Pericles Pio-Clementino Inv269.jpg")).toBe(true);
  });
  it("rejects unrelated files and scanned pages", () => {
    expect(relevantCommonsFile("teenager sleeping", "Glass figurine on table.jpg")).toBe(false);
    expect(relevantCommonsFile("healthy food teenager", "Annual report 2019 page 1.jpg")).toBe(false);
    expect(relevantCommonsFile("teenager growth", "Teenager growth chart.pdf")).toBe(false);
  });
});
