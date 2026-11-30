import { expect, it } from "vitest";
import { z } from "zod";
import { parseStructuredOutput, structuredIssuePaths } from "./structured-repair";
import { mergeStudioSourceNotes } from "@/server/studio/source-orchestration";

const text = (max: number) => z.string().trim().min(1).max(max);
const note = z.object({ title: text(150), summary: text(10000), topics: z.array(text(300)).min(1).max(20), limitations: z.array(text(500)).max(10), quotes: z.array(z.object({ sourceId: z.enum(["p1"]), text: text(1800) }).strict()).max(6) }).strict();
const good = { title: "Діагностична робота №4", summary: "Дроби, відсотки, рівняння.", topics: ["Дроби", "Відсотки"], limitations: [], quotes: [{ sourceId: "p1", text: "Завдання 1" }] };

it("keeps a valid answer unchanged", () => {
  expect(parseStructuredOutput(note, good)).toEqual({ success: true, data: good, repaired: false });
});
it.each([
  ["result envelope", { result: good }],
  ["any single-key envelope", { sourceNote: good }],
  ["one-element array", [good]],
  ["double-encoded JSON", JSON.stringify(good)],
  ["json fences", "```json\n" + JSON.stringify(good) + "\n```"],
  ["schema echo", { type: "object", properties: good }],
  ["extra root keys", { ...good, language: "uk", notes: "x" }],
  ["envelope with extra keys", { result: { ...good, extra: 1 }, status: "ok" }],
])("recovers content from %s", (_name, value) => {
  const parsed = parseStructuredOutput(note, value);
  expect(parsed.success).toBe(true);
  if (parsed.success) { expect(parsed.data).toEqual(good); expect(parsed.repaired).toBe(true); }
});
it("joins one note per fragment only through the explicit merge", () => {
  const second = { ...good, title: "Друга сторінка", summary: "Пропорції.", topics: ["Пропорції", "Дроби"], quotes: [] };
  expect(parseStructuredOutput(note, [good, second]).success).toBe(false);
  const merged = parseStructuredOutput(note, { result: [good, second] }, mergeStudioSourceNotes);
  expect(merged).toMatchObject({ success: true, data: { title: good.title, summary: "Дроби, відсотки, рівняння.\n\nПропорції.", topics: ["Дроби", "Відсотки", "Пропорції"] } });
});
it("never invents missing content and names root problems precisely", () => {
  const parsed = parseStructuredOutput(note, { result: { title: "Тільки назва" } });
  expect(parsed.success).toBe(false);
  if (!parsed.success) expect(structuredIssuePaths(parsed.error)).toContain("result_unrecognized_keys_result");
  const array = parseStructuredOutput(note, "not json");
  if (!array.success) expect(structuredIssuePaths(array.error)).toEqual(["result_invalid_type"]);
});
