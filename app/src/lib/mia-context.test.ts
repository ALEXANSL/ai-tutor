import { it, expect } from "vitest";
import { contextFor, localReply } from "./mia-context";

const rows = [
  { session: "new", question: "Продовжимо", answer: "Гаразд" },
  { session: "old", question: "Так", answer: "Добре" },
  { session: "old", question: "Хочу побачити море", answer: "Коли?" },
  { session: "older", question: "Мені цікаві планети", answer: "Розкажи більше" },
];
it("quotes the previous conversation without confirming a pending action", () => {
  expect(contextFor("На чому ми зупинилися?", rows, "new").quote).toBe("Хочу побачити море");
});
it("finds a prior topic and excludes unrelated conversations", () => {
  expect(contextFor("Нагадай, що ми обговорювали про планети?", rows, "new").quote).toBe("Мені цікаві планети");
  expect(contextFor("Що я казав про космос?", rows, "new").quote).toBeUndefined();
  expect(contextFor("Інша тема", rows, "new").memory.length).toBe(1);
});
it("bounds model context, orders recent turns and uses no actions", () => {
  const history = Array.from({ length: 9 }, (_, i) => ({ session: "new", question: String(i), answer: "a".repeat(900) }));
  const { memory } = contextFor("Планети", [...history, ...rows.slice(1)], "new");
  expect(memory.map(m => m.question)).toEqual(["Мені цікаві планети", "3", "2", "1", "0"]);
  expect(memory[1]!.answer.length).toBe(320);
  expect(localReply("Складний, давай пожартуємо")).toContain("кіт");
});
