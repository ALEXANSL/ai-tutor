import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { fitSlideText } from "./text-layout";
import { boardRows, boardScale, equalsBreaks, wrapLongNotes } from "./math/board";

it("keeps a number and its unit on one line", () => {
  for (let w = 2; w < 6; w += 0.25) for (const line of fitSlideText("Де тепліше: −3 °C чи −7 °C?", w, 3, 24)?.lines ?? []) expect(line).not.toMatch(/^°|\d$/u);
});
it("writes a long note in two lines instead of shrinking the whole board", async () => {
  const rows = await boardRows([{ note: "За зростанням: від меншого до більшого.", tex: "" }, { note: "Отже:", tex: "" }]);
  const wrapped = await wrapLongNotes(rows, 4.5, 4.5);
  expect(wrapped).toHaveLength(3);
  expect(boardScale(wrapped, 4.5, 4.5)).toBeGreaterThan(boardScale(rows, 4.5, 4.5));
  expect(wrapped.map(r => r.note).join(" ")).toBe("За зростанням: від меншого до більшого. Отже:");
});
it("carries a long formula to the next line at «=» instead of running off the sheet", async () => {
  expect(equalsBreaks("-\\frac{1}{4}+\\left(a=b\\right)=-(3=3)=5")).toHaveLength(2);
  const rows = await boardRows(["30", "25"].map(n => ({ note: "Розв’язання:", tex: `-4{,}27+(-${n})=-(4{,}27+${n})=-${n}` })));
  const wrapped = await wrapLongNotes(rows, 4.9, 4.5);
  expect(boardScale(wrapped, 4.9, 4.5, 0)).toBeGreaterThan(0.95);
  expect(wrapped.length).toBeGreaterThan(3);
});
