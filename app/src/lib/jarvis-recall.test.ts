import { describe, expect, it } from "vitest";
import { recall as recallAt, type RecallRoom } from "./jarvis-recall";

const recall = (message: string, all: readonly RecallRoom[]) => recallAt(message, all, new Date("2026-12-12T18:00:00Z"), "UTC");

// Made-up discussions only.
const room = (id: string, title: string, said: string[] = [], more: Partial<RecallRoom> = {}): RecallRoom =>
  ({ id, title, question: title, updatedAt: `2026-12-${id.padStart(2, "0")}T10:00:00Z`, said: said.map(text => ({ text })), ...more });
const school = room("10", "Курс про безпеку в інтернеті для школи", ["Озвучення після затвердження сценарію"]);
const adults = room("11", "Курс англійської для дорослих", ["Модулі по 15 хвилин"]);
const garden = room("12", "Коли садити тюльпани на дачі", ["Восени, до заморозків"]);
const rooms = [school, adults, garden];

describe("recall", () => {
  it("goes on with the only discussion that fits, whatever the word endings", () => {
    expect(recall("Продовжимо курс з безпекою", rooms)).toEqual({ kind: "one", id: "10" });
    expect(recall("Повернімося до тюльпанів", rooms)).toEqual({ kind: "one", id: "12" });
    expect(recall("Що ми вже вирішили про озвучення сценарію?", rooms)).toEqual({ kind: "one", id: "10" });
  });
  it("asks which one when two fit equally, with a date and what tells them apart", () => {
    const r = recall("Продовжимо курс", rooms);
    expect(r.kind === "choose" && r.choices.map(c => c.id).sort()).toEqual(["10", "11"]);
    expect(r.kind === "choose" && r.choices.find(c => c.id === "11")).toEqual({ id: "11", title: adults.title, at: adults.updatedAt, gist: "Модулі по 15 хвилин" });
  });
  it("offers the latest open discussions when no subject is named", () => {
    const r = recall("Давай продовжимо", [...rooms, room("13", "Закрита тема", [], { archived: true })]);
    expect(r.kind === "choose" && r.choices.map(c => c.id)).toEqual(["12", "11", "10"]);
    expect(recall("Давай продовжимо", [])).toEqual({ kind: "none", asked: true });
  });
  it("without a request to go on links only a strong match", () => {
    expect(recall("Який курс зробити наступним?", rooms)).toEqual({ kind: "none", asked: false });
    expect(recall("Курс про безпеку на дорозі та перші кроки водія", rooms)).toEqual({ kind: "none", asked: false });
    expect(recall("Скільки уроків у курсі безпеки в інтернеті для школи?", rooms)).toEqual({ kind: "one", id: "10" });
  });
  it("says that nothing was found and never links a new subject", () => {
    expect(recall("Продовжимо про ремонт кухні", rooms)).toEqual({ kind: "none", asked: true });
    expect(recall("Це нова тема: курс безпеки в інтернеті для школи", rooms)).toEqual({ kind: "none", asked: false });
  });
  it("takes the newest discussion of the same case, even in a loop, and does not ask between its parts", () => {
    const later = room("14", "Тривалість модулів", [], { basedOnId: "10" });
    expect(recall("Продовжимо курс з безпекою", [...rooms, later])).toEqual({ kind: "one", id: "14" });
    const loop = [{ ...school, basedOnId: "14" }, { ...later, title: "Безпека: модулі" }];
    expect(recall("Продовжимо про безпеку", loop)).toEqual({ kind: "one", id: "14" });
  });
  it("keeps subjects that only begin like a small word", () => {
    const two = [room("1", "Відео для каналу"), room("2", "Температура акваріума"), room("3", "Центр аналітики")];
    for (const [q, id] of [["Продовжимо про відео", "1"], ["Продовжимо про температуру", "2"], ["Продовжимо про центр", "3"]] as const) expect(recall(q, two)).toEqual({ kind: "one", id });
  });
  it("tells numbers apart", () => {
    const prs = [room("1", "PR 1234"), room("2", "PR 12345")];
    expect(recall("Продовжимо про 12345", prs)).toEqual({ kind: "one", id: "2" });
    expect(recall("Продовжимо про 12345", prs.slice(0, 1))).toEqual({ kind: "none", asked: true });
    const two = [room("1", "План на 45 хвилин"), room("2", "План на 450 хвилин")];
    expect(recall("Повернімося до плану на 45", two)).toEqual({ kind: "one", id: "1" });
  });
});

describe("recall by days", () => {
  it("goes on with the discussion of the named day", () => {
    expect(recall("Продовжимо вчорашню розмову", rooms)).toEqual({ kind: "one", id: "11" });
    expect(recall("Повернімося до курсу, що був позавчора", rooms)).toEqual({ kind: "one", id: "10" });
  });
  it("forgets the day when nothing was discussed then", () => {
    expect(recall("Продовжимо курс з безпекою, що був тиждень тому", rooms)).toMatchObject({ kind: "one", id: "10" });
  });
  it("does not take a day of a new idea for a wish to go on", () => {
    expect(recall("Вчора в школі була контрольна", rooms)).toEqual({ kind: "none", asked: false });
  });
});
