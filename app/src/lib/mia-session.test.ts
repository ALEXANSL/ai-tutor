import { it, expect } from "vitest";
import { converse } from "./mia-dialogue";
import { applyControl, confirmation, overview, replay } from "./mia-session";
import { noteFrom } from "./voice-fields";

const ask = (s: string) => converse({}, s, "Міа");
const rows = (...phrases: string[]) => phrases.map(question => ({ question, answer: "Готово" }));

it("only navigates after a separate loss warning and an explicit decision", () => {
  const prompt = ask("Відкрий бібліотеку");
  const warning = confirmation(prompt, "так")!;
  expect(warning.destination).toBeUndefined();
  expect(warning.next.reply).toContain("Незбережені");
  expect(confirmation(warning.next, "так")?.destination).toBeUndefined();
  expect(confirmation(warning.next, "залишайся")?.next.command).toBeUndefined();
  expect(confirmation(prompt, "перейти без збереження")).toBeUndefined();
  expect(confirmation(warning.next, "Перейти без збереження.")?.destination).toBe("/parent/catalog");
});

it("applies a confirmed theme locally and consumes it once", () => {
  const decision = confirmation(ask("Темна тема"), "Так!")!;
  const applied: string[] = [];
  applyControl(decision.control!, value => applied.push(value));
  expect(applied).toEqual(["dark"]);
  expect(confirmation(decision.next, "так")).toBeUndefined();
  expect(confirmation(ask("Вниз"), "так")?.control?.action).toBe("bottom");
});

it("restores the brief without repeating notes, tools or approvals", () => {
  const turns = rows("Створи курс про космос", "Для дітей", "Розпізнати планети", "шість", "Історії",
    "так", "Додай коментар до серії два: коротше");
  const restored = replay(turns, "Міа");
  expect(restored.course).toBe(true);
  expect(restored.draft).toContain("6 уроків");
  expect(restored.draft).toContain("космос");
  expect(replay(rows("Темна тема"), "Міа").command).toBeUndefined();
  expect(replay(rows("Озвуч звіт про канали"), "Міа").read).toBeUndefined();
  expect(overview(turns).title).toBe(turns[0]!.question);
  expect(overview(turns).topics).toContain("Курси");
  expect(overview(rows("Створи курс", "так")).synopsis).toContain("Створи курс");
});

it("preserves a real answer during course intake", () => {
  expect(replay(rows("Створи курс", "Так"), "Міа").state.brief?.topic).toBe("Так");
});

it("understands spoken episode numbers without rewriting the comment", () => {
  expect(noteFrom("Коментар до серії два: два приклади")).toEqual({
    field: "data-mia-episode", number: "2", text: "два приклади",
  });
});

it("never parses archived free conversation as a course or command", () => {
  const result = replay([{ chat: true, question: "Створи курс про космос", answer: "Поговоримо про планети." }], "Міа");
  expect(result.state.waiting).toBeUndefined();
  expect(result.command).toBeUndefined();
});
