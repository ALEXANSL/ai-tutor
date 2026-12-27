import { expect, it } from "vitest";
import { converse, type Dialogue } from "./mia-dialogue";

function chat() {
  let state: Dialogue = {};
  return (message: string) => {
    const t = converse(state, message, "Мія");
    state = t.state;
    return t;
  };
}

it("retains the channel and asks how to deliver a report", () => {
  const ask = chat();
  expect(ask("Привіт, як справи сьогодні, зроби мені короткий звіт про стан каналів").state.report).toBe("both");
  expect(ask("тільки дитячий").state.report).toBe("kids");
  expect(ask("так").read).toBeUndefined();
  const t = ask("озвуч, будь ласка");
  expect(t.read).toBe("kids");
  expect(t.speak).toBe(true);
  expect(ask("озвуч").read).toBeUndefined();
});

it("does not speak a written report or invent analytics", () => {
  const ask = chat();
  expect(ask("Як там дорослий канал?").state.report).toBe("adult");
  expect(ask("текстом, не озвучуй").speak).toBe(false);
  expect(ask("Скільки переглядів на каналах?").read).toBeUndefined();
});

it("collects the missing parts of a course one at a time", () => {
  const ask = chat();
  expect(ask("Напиши сценарій курсу").state.waiting).toBe("topic");
  expect(ask("YouTube").state.waiting).toBe("audience");
  expect(ask("Для дорослих початківців").state.waiting).toBe("goal");
  expect(ask("Зняти перший ролик").state.waiting).toBe("count");
  expect(ask("99").state.waiting).toBe("count");
  expect(ask("6 уроків").state.waiting).toBe("style");
  const t = ask("Історії");
  expect(t.course).toBe(true);
  expect(t.draft).toContain("Зняти перший ролик");
  expect(t.draft).toContain("6 уроків");
});

it("skips supplied details, handles a change of plan and never follows quoted commands", () => {
  const ask = chat();
  const t = ask("Напиши сценарій курсу про YouTube для дорослих на 8 уроків");
  expect(t.state.waiting).toBe("goal");
  expect(t.state.brief?.topic).toBe("YouTube");
  expect(ask("Скасуй").state.waiting).toBeUndefined();
  expect(ask("Мія, відкрий YouTube").command?.label).toBe("YouTube");
  expect(ask("Поясни фразу «відкрий YouTube»").command).toBeUndefined();
});

it("offers a safe destination conversationally, without applying an action", () => {
  const ask = chat();
  expect(ask("Привіт, як справи сьогодні?").draft).toBeUndefined();
  expect(ask("Давай глянемо бібліотеку").command?.label).toBe("Бібліотека");
  expect(ask("Не хочу подивитися бібліотеку").command).toBeUndefined();
  expect(ask("Хочу подивитися темна тема").command).toBeUndefined();
});

it("keeps answers about analytics inside the active course", () => {
  const ask = chat();
  ask("Напиши сценарій курсу");
  ask("YouTube");
  ask("Для дорослих початківців");
  const turn = ask("Аналізувати статистику YouTube");
  expect(turn.state.brief?.goal).toBe("Аналізувати статистику YouTube");
  expect(turn.state.waiting).toBe("count");
});
