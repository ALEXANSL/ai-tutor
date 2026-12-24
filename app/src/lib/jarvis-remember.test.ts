import { expect, it } from "vitest";
import type { Fragment } from "./brainstorm-search";
import { asksWhatWasDecided, remember, type MemoryRoom } from "./jarvis-remember";

const room = (id: string, title: string, updatedAt: string, said: Fragment[]): MemoryRoom => ({ said, item: { id, title, question: title, state: "finished", round: 0, costUsd: 0, createdAt: updatedAt, updatedAt } });
const d = (text: string, at: string): Fragment => ({ kind: "decision", text, at });
const rooms = [
  room("kids", "Курс для школярів", "2026-12-20", [d("Озвучення після сценарію", "2026-12-18"), d("Шість модулів", "2026-12-19"), { kind: "agreed", text: "Озвучення робити двома голосами" }]),
  room("site", "Сайт курсів", "2026-12-22", [{ kind: "agreed", text: "Спершу дві сторінки" }]),
  room("math", "Дроби", "2026-12-21", [d("Розв'язок під умовою", "2026-12-21")]),
];

it("tells a question about decisions from an idea", () => {
  for (const q of ["Що ми вже вирішили?", "що ми вирішили про озвучення", "Чи ми домовились про сайт?", "Нагадай, яке було рішення щодо дробів", "які наші домовленості про курс"]) expect(asksWhatWasDecided(q), q).toBe(true);
  for (const q of ["Вирішимо, який курс робити", "Чи варто міняти рішення про голос?", "Зроби план курсу", `Що ми вирішили ${"довгий опис ".repeat(30)}`]) expect(asksWhatWasDecided(q), q).toBe(false);
});
it("answers with the parent's decision about the subject", () => {
  expect(remember("Що ми вирішили про озвучення?", rooms)).toEqual([{ id: "kids", title: "Курс для школярів", kind: "decision", text: "Озвучення після сценарію", at: "2026-12-18" }]);
  expect(remember("Що ми вирішили про дроби?", rooms).map(r => r.text)).toEqual(["Розв'язок під умовою"]);
});
it("names an agreement of the AIs as theirs when the parent decided nothing", () => {
  expect(remember("що ми вирішили про сайт", rooms)).toMatchObject([{ id: "site", kind: "agreed" }]);
});
it("lists the latest own decisions without a subject", () => {
  expect(remember("Що ми вже вирішили?", rooms).map(r => r.text)).toEqual(["Розв'язок під умовою", "Шість модулів", "Озвучення після сценарію"]);
});
it("never passes a guess for a decision", () => {
  expect(remember("що ми вирішили про домашні тварини", rooms)).toEqual([]);
  expect(remember("що ми вирішили про озвучення мультфільму", rooms)).toEqual([]);
});
