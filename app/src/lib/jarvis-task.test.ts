import { expect, it } from "vitest";
import { forAdults, guessTask, intentOf, seriesRequest, startCost, studioValues, subjectIn, taskSchema, titleOf, type Task } from "./jarvis-task";
import { scenarioRequestSchema } from "./scenario-studio";
import { studioRequestSchema } from "./studio";

const subjects = [
  { id: "00000000-0000-4000-8000-000000000001", name: "Математика" }, { id: "00000000-0000-4000-8000-000000000002", name: "Українська мова" },
  { id: "00000000-0000-4000-8000-000000000003", name: "Українська література" }, { id: "00000000-0000-4000-8000-000000000004", name: "Англійська мова" },
];
const task = (over: Partial<Task>): Task => ({ id: "00000000-0000-4000-8000-0000000000aa", kind: "lesson", title: "Дроби", text: "Створи урок про дроби", count: 1, subjectId: null, format: "documentary", minutes: 5, ...over });

it.each([
  ["Створи урок про дроби", "lesson"], ["Урок з математики: відсотки", "lesson"], ["Підготуй презентацію про вулкани", "lesson"],
  ["Зроби курс з 6 уроків про космос", "course"], ["Хочу курс для дорослих про ChatGPT", "course"], ["Курс: кібербезпека для новачків", "course"],
  ["Зроби мультфільм про динозаврів на 5 серій", "series"], ["Напиши сценарії про Стародавній Єгипет", "series"],
  ["Зроби випуск новин ШІ", "youtube"], ["Створи шортси з останнього уроку", "youtube"],
  ["Додай кнопку на екран уроку", "dev"], ["Виправ помилку в Майстерні курсів", "dev"], ["Додай на сторінку курсів фільтр", "dev"],
])("«%s» goes to %s", (text, intent) => expect(intentOf(text)).toBe(intent));

it.each([
  "Чи варто робити курс про ChatGPT?", "Обговоріть, який урок зробити першим", "Кабінет сьогодні працює швидко",
  "Як краще пояснити дроби", "Донька сьогодні пропустила урок", "Привіт", "", "Дослідницька робота",
])("«%s» stays a conversation", text => expect(intentOf(text)).toBe("talk"));

it.each([
  ["Створи урок про дроби", "Дроби"], ["Джарвіс, будь ласка, зроби мені короткий урок на тему Вулкани. І додай досліди.", "Вулкани"],
  ["Зроби курс з 6 уроків про космос", "Космос"], ["Хочу курс для дорослих про ChatGPT", "ChatGPT"], ["Урок", "Урок"], ["Створи урок з математики про дроби", "Дроби"], ["Урок з української мови: іменник", "Іменник"],
  ["Зроби мультфільм про динозаврів на 5 серій по 3 хвилини", "Динозаврів"], ["Зроби курс про космос на 6 уроків", "Космос"], ["Квадратні рівняння", "Квадратні рівняння"],
])("«%s» is named «%s»", (text, title) => expect(titleOf(text)).toBe(title));

it("reads the number, length and look from the words", () => {
  expect(guessTask("course", "Зроби курс з шести уроків", subjects).count).toBe(6);
  expect(guessTask("course", "Зроби курс для дорослих", subjects).count).toBe(4);
  expect(guessTask("course", "Зроби курс про космос", subjects).count).toBe(8);
  expect(guessTask("series", "Мультфільм про Роа, 7 серій по 3 хвилини", subjects)).toMatchObject({ count: 7, minutes: 3, format: "cartoon" });
  expect(guessTask("series", "Серія про піраміди", subjects)).toMatchObject({ count: 5, minutes: 5, format: "documentary" });
});

it("names a subject only when it is certain", () => {
  expect(subjectIn("Урок з математики про дроби", subjects)).toBe(subjects[0]!.id);
  expect(subjectIn("Урок з української літератури", subjects)).toBe(subjects[2]!.id);
  expect(subjectIn("Урок українською", subjects)).toBeNull();
  expect(subjectIn("Урок про дроби", subjects)).toBeNull();
});

it("makes requests the studios accept", () => {
  for (const t of [task({}), task({ kind: "course", count: 6, subjectId: subjects[3]!.id }), task({ kind: "adult", count: 4 })])
    expect(studioRequestSchema.safeParse(studioValues(t, 6, "Англійська мова")).error).toBeUndefined();
  expect(studioValues(task({ kind: "course", count: 6 }), 6, "Англійська мова").targetLanguage).toBe("en");
  expect(studioValues(task({ kind: "adult", count: 4 }), 6, null)).toMatchObject({ audience: "adult", subjectId: null, lessonCount: 4 });
  expect(scenarioRequestSchema.safeParse(seriesRequest(task({ kind: "series", count: 5 }))).error).toBeUndefined();
});

it("refuses a course of one lesson and tells the price before anything starts", () => {
  expect(taskSchema.safeParse(task({ kind: "course", count: 1 })).success).toBe(false);
  expect(taskSchema.safeParse(task({ kind: "series", count: 41 })).success).toBe(false);
  expect(startCost("lesson", 1).button).toContain("$4");
  expect(startCost("course", 6).note).toContain("$30");
  expect(startCost("series", 5).button).toContain("$0,04");
});

it("tells adults from children", () => {
  expect(forAdults("Курс для дорослих")).toBe(true);
  expect(forAdults("Курс про ChatGPT для дітей")).toBe(false);
  expect(forAdults("Курс про космос")).toBe(false);
});
