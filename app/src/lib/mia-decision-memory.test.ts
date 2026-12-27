import { expect, it } from "vitest";
import { decisionMemoryTurn, decisionQuestion, lookupDecisionMemory, type DecisionMemoryResult } from "./mia-decision-memory";
import { converse } from "./mia-dialogue";
import { socialIntent } from "./mia-presence";

it("recognizes explicit shared-memory questions without hijacking ordinary conversation", () => {
  expect(decisionQuestion("Міа, що ми вирішили про Claude?", "Міа")).toBe("що ми вирішили про Claude?");
  expect(decisionQuestion("Софіє, нагадай рішення про голос", "Софіє")).toBe("нагадай рішення про голос");
  expect(decisionQuestion("Що ми вирішили про Джарвіс?", "Міа")).toBe("Що ми вирішили про Джарвіс?");
  expect(decisionQuestion("Що ми вирішили вчора, Міа?", "Міа")).toBe("Що ми вирішили вчора?");
  expect(decisionQuestion("Можеш нагадати рішення про голос?", "Міа")).toBe("Нагадай рішення про голос?");
  for (const text of ["Створи курс про гори", "Що я казав про голос?", "Привіт", "Чи варто міняти рішення?", "Створи курс про те, що ми вирішили про голос"]) {
    expect(decisionQuestion(text, "Міа")).toBeUndefined();
  }
});

const found: DecisionMemoryResult = { status: "ok", found: [
  { id: "demo-1", title: "Курс", kind: "decision", at: "2026-12-20", text: "Озвучення після сценарію" },
  { id: "demo-2", title: "Голос", kind: "agreed", at: "2026-12-21", text: "Перевірити на демо" },
] };
it("gives a short attributed result and returns to the open course question", () => {
  const course = converse({}, "Створи курс про гори", "Міа");
  const next = decisionMemoryTurn(course, found);
  expect(next.reply).toContain("Твоє рішення: «Озвучення після сценарію»");
  expect(next.reply).toContain("Інші записи й джерела на екрані.");
  expect(next.reply).toContain(course.reply);
  expect(next.state).toEqual(course.state);
  expect(next.command).toBeUndefined();
  expect(decisionMemoryTurn({ state: {}, reply: "" }, { status: "ok", found: [found.found[1]!] }).reply).toContain("Домовленість ШІ");
});
it("distinguishes no match from unavailable and keeps completed draft without commands", () => {
  const course = { state: {}, reply: "Готово", draft: "Шість уроків", course: true, leaving: true };
  const none = decisionMemoryTurn(course, { status: "ok", found: [] });
  const fail = decisionMemoryTurn(course, { status: "unavailable" });
  expect(none.reply).toContain("не знайшла");
  expect(fail.reply).toContain("недоступна");
  expect(fail.draft).toBe(course.draft);
  expect(fail.course).toBe(true);
  expect(fail.leaving).toBeUndefined();
});
it("uses one read, returns no guess on failure and bounds waiting", async () => {
  let calls = 0;
  expect(await lookupDecisionMemory("Що ми вирішили?", async () => { calls++; return found; })).toEqual(found);
  expect(calls).toBe(1);
  expect(await lookupDecisionMemory("Що ми вирішили?", async () => { throw Error("Offline"); })).toEqual({ status: "unavailable" });
  expect(await lookupDecisionMemory("Що ми вирішили?", () => new Promise(() => {}), 5)).toEqual({ status: "unavailable" });
});

it("routes natural lead-ins and dated past decisions to shared memory without losing the date", () => {
  for (const [phrase, query] of [
    ["Скажи, що ми вирішили про голос", "що ми вирішили про голос"],
    ["Привіт, що ми вирішили про голос?", "що ми вирішили про голос?"],
    ["Міа, привіт, що ми вирішили?", "що ми вирішили?"],
    ["Ну що ми вирішили…", "що ми вирішили…"],
    ["Добре, а що ми вирішили?", "що ми вирішили?"],
    ["Слухай, що ми вирішили?", "що ми вирішили?"],
    ["Пам’ятаєш, що ми вирішили?", "що ми вирішили?"],
    ["Міа, будь ласка, нагадай рішення про голос", "нагадай рішення про голос"],
    ["Вчора що ми вирішили", "Вчора що ми вирішили"],
    ["Що ми ухвалили про голос?", "Що ми ухвалили про голос?"],
  ]) {
    expect(socialIntent(phrase!, "Міа"), phrase).toBeUndefined();
    expect(decisionQuestion(phrase!, "Міа"), phrase).toBe(query);
  }
  expect(decisionQuestion("Привіт, Софіє, нагадай рішення про голос", "Софіє")).toBe("нагадай рішення про голос");
});
it("leaves general questions, future decisions and compound commands in normal dialogue", () => {
  for (const phrase of ["Яке рішення краще?", "Які рішення приймають у школі для учнів?", "Яке рішення ми приймемо?", "Що ми вирішили? Створи курс про гори", "Що ми вирішили. Створи курс про гори", "Скажи, як створити курс про те, що ми вирішили"]) {
    expect(decisionQuestion(phrase, "Міа"), phrase).toBeUndefined();
  }
});

it("routes concise follow-ups to decision memory even after a vocative", () => {
  for (const [phrase, query] of [
    ["Про що ми домовилися?", "Про що ми домовилися?"],
    ["Міа, про що ми домовились щодо голосу?", "про що ми домовились щодо голосу?"],
    ["Які рішення про голос?", "Які рішення про голос?"],
    ["Які рішення є про голос?", "Які рішення є про голос?"],
    ["Які рішення є про голос вчора?", "Які рішення є про голос вчора?"],
    ["Чи ми вже вирішили щось про голос?", "Чи ми вже вирішили щось про голос?"],
  ]) {
    expect(socialIntent(phrase!, "Міа"), phrase).toBeUndefined();
    expect(decisionQuestion(phrase!, "Міа"), phrase).toBe(query);
  }
  expect(decisionQuestion("Яке рішення краще?", "Міа")).toBeUndefined();
  expect(decisionQuestion("Які рішення про голос? Створи курс", "Міа")).toBeUndefined();
});
