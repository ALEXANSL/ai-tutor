import { expect, it } from "vitest";
import type { Fragment } from "./brainstorm-search";
import { asksWhatWasDecided, remember as rememberAt, type MemoryRoom } from "./jarvis-remember";

const remember = (message: string, all: readonly MemoryRoom[]) => rememberAt(message, all, new Date("2026-12-22T18:00:00Z"), "UTC");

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
it("understands days wherever they stand", () => {
  for (const q of ["Що ми вирішили вчора?", "Що ми вчора вирішили про дроби?", "що ми обговорювали минулого тижня", "Про що ми говорили 20 грудня?"]) expect(asksWhatWasDecided(q), q).toBe(true);
  for (const q of ["Що ми обговорювали", "Вчора бачив курс, зробимо такий?"]) expect(asksWhatWasDecided(q), q).toBe(false);
});
it("keeps to the asked days", () => {
  expect(remember("Що ми вирішили вчора?", rooms).map(r => r.text)).toEqual(["Розв'язок під умовою"]);
  expect(remember("Що ми вирішили 18 грудня про озвучення?", rooms).map(r => r.text)).toEqual(["Озвучення після сценарію"]);
  expect(remember("Що ми вирішили вчора про озвучення?", rooms)).toEqual([]);
  expect(remember("Що ми вирішили сьогодні?", rooms)).toMatchObject([{ id: "site", kind: "agreed" }]);
  expect(remember("Що ми вирішили минулого місяця?", rooms)).toEqual([]);
});
it("lists what was discussed on those days", () => {
  expect(remember("Що ми обговорювали позавчора?", rooms)).toEqual([{ id: "kids", title: "Курс для школярів", kind: "talk", text: "Курс для школярів", at: "2026-12-20" }]);
  expect(remember("Що ми обговорювали про сайт на цьому тижні?", rooms).map(r => r.id)).toEqual(["site"]);
});

it("keeps a named AI provider and a single digit as the actual topic", () => {
  const mixed = [
    room("a", "Голос", "2026-12-20", [d("Claude перевіряє зміни", "2026-12-20")]),
    room("b", "Реліз", "2026-12-22", [d("Codex пише тести", "2026-12-22")]),
    room("c", "Випуск 2", "2026-12-21", [d("Другий епізод із графікою", "2026-12-21")]),
    room("d", "Випуск 20", "2026-12-22", [d("Двадцятий епізод з музикою", "2026-12-22")]),
  ];
  expect(remember("Що ми вирішили про Клод?", mixed).map(r => r.id)).toEqual(["a"]);
  expect(remember("Джарвіс, що ми вирішили про Claude?", mixed).map(r => r.id)).toEqual(["a"]);
  expect(remember("Що ми вирішили про випуск 2?", mixed).map(r => r.id)).toEqual(["c"]);
});
it("does not present an unrelated decision when only a comment mentions the topic", () => {
  const mixed = [
    room("a", "Курси", "2026-12-20", [d("Шість модулів", "2026-12-20"), { kind: "comment", text: "Мікрофон іноді вимикається" }]),
    room("b", "Голос", "2026-12-19", [{ kind: "agreed", text: "Мікрофон після фрази" }, d("Залишити темний фон", "2026-12-19")]),
    room("c", "Розробка", "2026-12-18", [d("Мікрофон лише після озвучення", "2026-12-18")]),
  ];
  expect(remember("Що ми вирішили про мікрофон?", mixed).map(r => [r.id, r.kind])).toEqual([["c", "decision"], ["b", "agreed"]]);
});
it("finds decisions beyond three earlier rooms with empty matching discussions", () => {
  const empty = Array.from({ length: 4 }, (_, i) => room("empty" + i, "Гори", "2026-12-22", []));
  const real = room("real", "План уроку", "2026-12-18", [d("Гори вивчаємо за картою", "2026-12-18")]);
  expect(remember("Що ми вирішили про гори?", [...empty, real]).map(r => r.id)).toEqual(["real"]);
});
it("does not include private rooms in any shared-memory answer", () => {
  const hidden = room("private", "Гори", "2026-12-22", [d("Приватне рішення про гори", "2026-12-22")]);
  hidden.item.private = true;
  expect(remember("Що ми вирішили про гори?", [hidden])).toEqual([]);
  expect(remember("Що ми вже вирішили?", [hidden])).toEqual([]);
});

it("requires a multiword topic in the decision plus its heading, not scattered unrelated comments", () => {
  const mixed = [
    room("a", "Редактор", "2026-12-20", [d("Голос увімкнути", "2026-12-20"), { kind: "comment", text: "Claude перевірить іншу задачу" }]),
    room("b", "Claude", "2026-12-19", [d("Голос після перевірки", "2026-12-19")]),
  ];
  expect(remember("Що ми вирішили про голос Claude?", mixed).map(r => r.id)).toEqual(["b"]);
});

it("ignores conversational fillers and past decision verbs, including dated questions", () => {
  const mountain = room("mountain", "Курс про гори", "2026-12-21", [d("Шість модулів, перший про Карпати", "2026-12-21")]);
  for (const phrase of [
    "Нагадай, будь ласка, рішення про Карпати",
    "Які рішення ми ухвалили про курс?",
    "Яке рішення прийняли про Карпати?",
    "Скажи, що ми ухвалили про Карпати?",
    "Вчора, що ми вирішили про Карпати?",
    "Вчора, слухай, що ми вирішили про Карпати?",
  ]) {
    expect(asksWhatWasDecided(phrase), phrase).toBe(true);
    expect(remember(phrase, [mountain]).map(r => r.id), phrase).toEqual(["mountain"]);
  }
  expect(remember("Вчора що ми вирішили про Карпати?", [mountain]).map(r => r.kind)).toEqual(["decision"]);
  expect(remember("Позавчора що ми вирішили про Карпати?", [mountain])).toEqual([]);
});
it("does not interpret generic or compound requests as memory questions", () => {
  for (const phrase of ["Яке рішення краще?", "Які рішення приймають у школі для учнів?", "Яке рішення ми приймемо?", "Що ми вирішили? Створи курс про гори", "Створи курс про те, що ми вирішили"]) expect(asksWhatWasDecided(phrase), phrase).toBe(false);
});
it("prioritizes the matching owner decision even when the AI alone repeats the keyword", () => {
  const voice = room("voice", "Голос", "2026-12-21", [d("Вимкнути", "2026-12-21"), { kind: "agreed", text: "Голос увімкнути" }]);
  const ai = room("ai", "Інше", "2026-12-22", [{ kind: "agreed", text: "Голос перевірити" }]);
  expect(remember("Що ми вирішили про голос?", [voice, ai]).map(r => [r.kind, r.text])).toEqual([
    ["decision", "Вимкнути"], ["agreed", "Голос перевірити"],
  ]);
});

it("recognizes concise and prepositional past-decision questions, without a spurious subject", () => {
  const voice = room("voice", "Голос", "2026-12-21", [d("Вимкнути", "2026-12-21")]);
  for (const phrase of [
    "Про що ми домовилися?",
    "Міа, про що ми домовились щодо голосу?",
    "Які рішення про голос?",
    "Які рішення є про голос?",
    "Які домовленості щодо голосу?",
    "Які рішення є про голос вчора?",
    "Чи ми вже вирішили щось про голос?",
  ]) {
    expect(asksWhatWasDecided(phrase), phrase).toBe(true);
    expect(remember(phrase, [voice]).map(r => [r.kind, r.text]), phrase).toEqual([["decision", "Вимкнути"]]);
  }
  expect(remember("Які рішення щодо голосу позавчора?", [voice])).toEqual([]);
  for (const phrase of ["Яке рішення краще?", "Які рішення приймають у школі?", "Які рішення про голос? Створи курс"]) {
    expect(asksWhatWasDecided(phrase), phrase).toBe(false);
  }
});
