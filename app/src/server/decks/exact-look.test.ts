import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { fitSlideText } from "./text-layout";
import { boardRows, boardScale, wrapLongNotes } from "./math/board";

it("keeps a number and its unit on one line", () => {
  for (let w = 2; w < 6; w += 0.25) for (const line of fitSlideText("Де тепліше: −3 °C чи −7 °C?", w, 3, 24)?.lines ?? []) expect(line).not.toMatch(/^°|\d$/u);
});
it("writes a long note in two lines instead of shrinking the whole board", async () => {
  const rows = await boardRows([{ note: "За зростанням: від меншого до більшого.", tex: "" }, { note: "Отже:", tex: "" }]);
  const wrapped = wrapLongNotes(rows, 4.5, 4.5);
  expect(wrapped).toHaveLength(3);
  expect(boardScale(wrapped, 4.5, 4.5)).toBeGreaterThan(boardScale(rows, 4.5, 4.5));
  expect(wrapped.map(r => r.note).join(" ")).toBe("За зростанням: від меншого до більшого. Отже:");
});
