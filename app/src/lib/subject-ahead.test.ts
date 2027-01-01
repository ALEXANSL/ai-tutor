import { expect, it } from "vitest";
import { aheadPlan, aheadRequest, aheadSuggestions, schoolTopicDates, topicOfTitle, worksByTopic, type AheadBaseTopic, type PreparedWork } from "./subject-ahead";
import { studioRequestSchema } from "./studio";
import type { SchoolEntryView } from "./eschool";

const topics: AheadBaseTopic[] = ["Відсоткові розрахунки", "Коло. Довжина кола", "Круг. Площа круга. Круговий сектор", "Стовпчасті діаграми", "Кругові діаграми", "Координатна пряма", "Протилежні числа"]
  .map((title, index) => ({ id: `00000000-0000-4000-8000-00000000000${index}`, title, pageFrom: 160 + index * 6, pageTo: 165 + index * 6, href: `/lesson/${index}` }));
const work = (extra: Partial<PreparedWork>): PreparedWork => ({ kind: "deck", id: "d", title: "", state: "done", href: "/parent/studio/presentations/d", topicIds: [], ...extra });
const entry = (topic: string, date: string, extra: Record<string, unknown> = {}) => ({ id: topic, entry: { topicId: null, source: { kind: "lesson", topic, text: "", lessonDate: date, cancelled: false, subject: "Математика", ...extra } } }) as unknown as SchoolEntryView;

it("takes the topic part of a week-plan title", () => {
  expect(topicOfTitle("Математика: Круг. Площа круга + ДЗ", "Математика")).toBe("Круг. Площа круга");
  expect(topicOfTitle("Як знайти площу круга: від змісту до задач", "Математика")).toBe("Як знайти площу круга: від змісту до задач");
});

it("links works to topics by explicit topic first, then by title", () => {
  const map = worksByTopic([
    work({ id: "a", topicIds: [topics[2]!.id], state: "preparing" }),
    work({ id: "b", topicIds: [topics[2]!.id], state: "done" }),
    work({ id: "c", kind: "lesson", title: "Коло. Довжина кола", state: "done" }),
  ], topics);
  expect(map.get(topics[2]!.id)?.id).toBe("b");
  expect(map.get(topics[1]!.id)?.id).toBe("c");
  expect(map.has(topics[3]!.id)).toBe(false);
});

it("offers the topics after the last prepared or last school one, skipping prepared ones", () => {
  const works = worksByTopic([work({ topicIds: [topics[2]!.id] }), work({ id: "x", topicIds: [topics[4]!.id] })], topics);
  const school = schoolTopicDates([entry("Коло. Довжина кола", "2026-12-08"), entry("Стовпчасті діаграми", "2026-12-12"), entry("Координатна пряма", "2026-12-20")], topics, "2026-12-15");
  expect(school.has(topics[5]!.id)).toBe(false);
  const plan = aheadPlan(topics, works, school);
  expect(plan.lastPrepared?.title).toBe("Кругові діаграми");
  expect(plan.lastSchool?.title).toBe("Стовпчасті діаграми");
  expect(plan.next).toBe(5);
  expect(aheadSuggestions(plan, 5).map(topic => topic.title)).toEqual(["Координатна пряма", "Протилежні числа"]);
});

it("a stuck attempt does not count as prepared", () => {
  const plan = aheadPlan(topics, worksByTopic([work({ topicIds: [topics[1]!.id], state: "stuck" })], topics), new Map());
  expect(plan.next).toBe(0);
  expect(aheadSuggestions(plan, 2).map(topic => topic.title)).toEqual(["Відсоткові розрахунки", "Коло. Довжина кола"]);
});

it("builds a valid Studio request: extended lesson on the base topic as a presentation", () => {
  const request = aheadRequest(topics[5]!, { id: "11111111-1111-4111-8111-111111111111", name: "Математика" }, { wish: "більше задач", budgetUsd: 3, grade: 6, extend: true, previous: "Кругові діаграми", following: "Протилежні числа" });
  expect(studioRequestSchema.parse(request)).toMatchObject({ mode: "extension", topicId: topics[5]!.id, output: "presentation", lessonCount: 1, title: "Математика: Координатна пряма" });
  expect(request.idea).toContain("Попередня тема за підручником — «Кругові діаграми»");
  expect(request.idea).toContain("Побажання тата:\nбільше задач");
});

it("continues the plan with the textbook's later topics that have no base lesson yet", async () => {
  const { textbookTail, isCheckTopic } = await import("./subject-ahead");
  const base = [{ id: "b1", title: "Коло. Довжина кола", pageFrom: 172, pageTo: 177, href: "/l/1" }, { id: "b2", title: "Домашня самостійна робота № 5 — адаптована тренувальна версія", pageFrom: null, pageTo: null, href: "/l/2" }];
  const book = (id: string, title: string, bookTitle: string, order: number) => ({ id, title, pageFrom: order, pageTo: order, href: null, book: bookTitle, order });
  const plan = textbookTail(base, [
    book("p2a", "Додатні та від'ємні числа. Число 0", "Математика. Частина 2", 0), book("p1a", "Коло. Довжина кола", "Математика. Частина 1", 22),
    book("p1b", "Домашня самостійна робота № 5", "Математика. Частина 1", 23), book("p2b", "Координатна пряма", "Математика. Частина 2", 1),
  ]);
  expect(plan.map(topic => topic.id)).toEqual(["b1", "b2", "p2a", "p2b"]);
  expect(textbookTail(base, [book("x", "Зовсім інша тема", "Книга", 1)]).map(topic => topic.id)).toEqual(["b1", "b2"]);
  expect(isCheckTopic("Завдання для перевірки знань до § 20–25")).toBe(true);
  expect(isCheckTopic("Кругові діаграми")).toBe(false);
});

it("D-269: a topic without a base lesson reads only its own textbook pages", () => {
  const subject = { id: "11111111-1111-4111-8111-111111111111", name: "Математика" }, options = { wish: "", budgetUsd: 3, grade: 6, previous: null, following: null };
  const topic = { id: "t", title: "Додавання від'ємних чисел", pageFrom: 36, pageTo: 40, href: null, materialId: "22222222-2222-4222-8222-222222222222" };
  expect(aheadRequest(topic, subject, { ...options, extend: false })).toMatchObject({ materialId: topic.materialId, pageFrom: 36, pageTo: 40 });
  expect(aheadRequest(topic, subject, { ...options, extend: true })).toMatchObject({ materialId: null, pageFrom: null, pageTo: null });
  expect(aheadRequest({ ...topic, materialId: undefined }, subject, { ...options, extend: false })).toMatchObject({ materialId: null, pageFrom: null });
});
