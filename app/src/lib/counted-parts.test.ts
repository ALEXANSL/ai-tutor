import { expect, it } from "vitest";
import { countedPartsFixes } from "./counted-parts";
const slide = (heading: string, n: number, layout = "cards", takeaway = "") => ({ heading, takeaway, visualType: "diagram", diagram: { layout, items: Array.from({ length: n }, (_, i) => ({ title: `т${i}`, note: "" })) } });
it("names a slide that promises more parts than it shows", () => {
  expect(countedPartsFixes([slide("Шість частин запиту", 4), slide("6 parts of a prompt", 5), slide("П’ять простих кроків", 4, "steps")]).map(f => f.slide)).toEqual([1, 2, 3]);
});
it("is silent when the numbers agree or nothing is counted", () => {
  expect(countedPartsFixes([slide("Шість частин запиту", 6), slide("Частини запиту", 4), slide("Дроби: 3/4 частини", 5), slide("Два береги", 3), { ...slide("Шість кроків", 4), visualType: "photo" }, null])).toEqual([]);
});
it("says when a list does not fit instead of dropping cards", () => {
  expect(countedPartsFixes([slide("Поради", 8)])[0]!.problem).toContain("8 карток");
});
