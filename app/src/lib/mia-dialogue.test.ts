import { expect, it } from "vitest";
import { converse, type Dialogue } from "./mia-dialogue";
import { confirmation } from "./mia-session";

function chat() {
  let state: Dialogue = {};
  return (message: string) => {
    const t = converse(state, message, "Мія");
    state = t.state;
    return t;
  };
}

it("reads a channel report at once, spoken or written as asked", () => {
  const ask = chat();
  const t = ask("Привіт, як справи сьогодні, зроби мені короткий звіт про стан каналів");
  expect(t.read).toEqual({ scope: "both", span: "28", focus: "summary" });
  expect(t.reply).toContain("Привіт");
  expect(ask("тільки дитячий").read).toEqual({ scope: "kids", span: "28", focus: "summary" });
  expect(ask("озвуч, будь ласка")).toMatchObject({ read: { scope: "kids", focus: "summary" }, speak: true });
  expect(ask("текстом, не озвучуй")).toMatchObject({ read: { scope: "kids", focus: "summary" }, speak: false });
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

it("keeps edits, advice and content requests out of the report and course wizards", () => {
  for (const text of [
    "Додай на сторінку YouTube огляд помилок завантаження",
    "Зроби для каналу ролик-огляд нових функцій застосунку",
    "Як збільшити перегляди на каналі?",
    "Зміни план курсу ChatGPT, додай модуль про приватність",
    "Обговоримо, чи варто створити курс Claude",
  ]) expect(chat()(text).draft).toBe(text);
});
it("accepts spoken lesson counts and clarifies ranges", () => {
  const ask = chat();
  ask("Напиши курс про космос для дітей");
  ask("Пояснювати рух планет");
  expect(ask("10-12 уроків").reply).toContain("одне число");
  expect(ask("шість").state.brief?.count).toBe("6");
});

it("never says the same thing in a circle, whichever way the question is put", () => {
  const seven = (words: string) => { const ask = chat(); return Array.from({ length: 7 }, () => ask(words)); };
  for (const words of ["Дай аналітику каналів", "Дай голосом аналітику каналів"]) {
    const turns = seven(words);
    expect(turns.map(t => t.read?.focus), words).toEqual(["summary", "top", "traffic", undefined, undefined, undefined, undefined]);
    expect(turns[3]!.command).toBeUndefined();
    expect(turns[4]).toMatchObject({ command: { href: "/parent/youtube-growth" }, reply: expect.stringContaining("Відкрити?") });
    expect(new Set(turns.slice(3, 6).map(t => t.reply)).size).toBe(3);
    expect(turns[6]!.reply.length).toBeLessThan(70);
  }
  const exact = seven("Скільки переглядів на каналах?");
  expect(exact.map(t => t.read?.focus)).toEqual(["summary", ...Array(6).fill(undefined)]);
  expect(exact[1]!.reply).toContain("тиждень чи лише один канал");
  expect(seven("Що у черзі на завантаження на YouTube?")[2]!.command).toMatchObject({ href: "/parent/youtube" });
});

it("leaves the circle with a new period, one channel or an explicit repeat", () => {
  for (const [words, read] of [["за тиждень", { span: "7", focus: "summary" }], ["тільки дитячий", { scope: "kids", focus: "summary" }], ["повтори", { focus: "summary" }], ["озвуч", { focus: "summary" }]] as const) {
    const ask = chat();
    for (let i = 0; i < 4; i++) ask("Скільки переглядів на каналах?");
    const turn = ask(words);
    expect(turn.read, words).toMatchObject(read);
    expect(turn.state.report?.stuck).toBeUndefined();
  }
  expect(chat()("Не про чергу, а про аналітику каналів").read).toMatchObject({ focus: "summary" });
});

it("tells where a section is, what it is for, and opens it, instead of reading its numbers", () => {
  const growth = { command: { href: "/parent/youtube-growth" } };
  for (const words of ["Де знайти аналітику каналів?", "Мія, де статистика каналів", "Марія де знайти статистику каналів", "Як мені подивитися статистику YouTube", "Що таке центр росту?"])
    expect(chat()(words), words).toMatchObject({ ...growth, reply: expect.stringContaining("Тут перегляди, підписники") });
  for (const words of ["Відкрий аналітику каналів", "Мія, відкрий статистику", "Перейди до статистики дитячого каналу"]) expect(chat()(words), words).toMatchObject(growth);
  expect(chat()("Де мені знайти чергу завантажень?").command).toMatchObject({ href: "/parent/youtube" });
  expect(chat()("Де знайти розклад?").command).toMatchObject({ href: "/parent/school" });
  expect(chat()("Покажи статистику каналів").read).toMatchObject({ focus: "summary" });
  for (const words of ["Де знайти статистику навчання?", "Відкрий аналітику каналів і опублікуй", "Не відкривай аналітику каналів", "Де взяти ідеї для каналу"]) expect(chat()(words).command, words).toBeUndefined();
  expect(confirmation(chat()("Де знайти аналітику каналів?"), "Так")?.next).toMatchObject({ leaving: true, command: growth.command });
  const ask = chat();
  ask("Статистика дитячого каналу за тиждень"); ask("Де знайти аналітику каналів?");
  expect(ask("які відео найкращі").read).toEqual({ scope: "kids", span: "7", focus: "top" });
});

it("distinguishes the adult course screen, channel summary, upload queue and publication records", () => {
  expect(chat()("Де знайти дорослі курси?").command).toMatchObject({ href: "/parent/course-studio" });
  expect(chat()("Статистика каналу дорослих курсів").read?.focus).toBe("summary");
  expect(chat()("Які завантаження на каналі дорослих курсів").read?.focus).toBe("uploads");
  expect(chat()("Який курс уже опубліковано на YouTube?").read).toBeUndefined();
});
