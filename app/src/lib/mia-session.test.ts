import { it, expect } from "vitest";
import { converse } from "./mia-dialogue";
import { applyControl, confirmation, needsModel, offerDiscussion, overview, replay, returnGreeting, socialTurn } from "./mia-session";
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

it("returns to the same unanswered course field after successive social turns", () => {
  const start = ask("Створи курс про гори");
  const hello = socialTurn(start, "hello", () => "Як справи?");
  expect(hello.reply).toBe("Привіт! Повернімося до курсу. " + start.reply);
  const thanks = socialTurn(hello, "thanks", () => "Будь ласка!");
  expect(thanks.reply).toBe("Будь ласка! Повернімося до курсу. " + start.reply);
  const smile = socialTurn(thanks, "smile", () => "Ось так?");
  expect(smile.reply).toBe("Усміхаюся! Повернімося до курсу. " + start.reply);
  const bye = socialTurn(smile, "bye", () => "Бувай!");
  expect(bye.farewell).toBe(true);
  expect(bye.reply).toBe("Бувай!");
  expect(returnGreeting(bye)).toBe("Знову вітаю! " + start.reply);
  expect(bye.state.waiting).toBe("audience");
  expect(converse(bye.state, "Для дітей", "Міа").state.waiting).toBe("goal");
});

it("keeps a completed course after thanks without reviving a pending action", () => {
  const course = rows("Створи курс про гори", "Для дітей", "Назвати вершини", "шість", "Історії");
  const thanks = { chat: true, question: "Дякую", answer: "Будь ласка!" };
  const restored = replay([...course, thanks], "Міа");
  expect(restored.course).toBe(true);
  expect(restored.draft).toContain("6 уроків");
  expect(restored.draft).toBe(replay(course, "Міа").draft);
  expect(restored.reply).toBe(thanks.answer);
  const warning = confirmation(ask("Відкрий бібліотеку"), "так")!.next;
  const after = socialTurn(warning, "thanks", () => thanks.answer);
  expect(after.command).toBeUndefined();
  expect(after.leaving).toBeUndefined();
  expect(confirmation(after, "перейти без збереження")).toBeUndefined();
});

it("asks aloud, with the price, before a voice phrase goes to the three AIs", () => {
  const offer = offerDiscussion(ask("Подумай, як зробити канал цікавішим"), 0.75);
  expect(offer.reply).toContain("75 центів");
  expect(confirmation(offer, "Так.")?.discuss).toBe("Подумай, як зробити канал цікавішим");
  expect(confirmation(offer, "Ні")).toMatchObject({ next: { state: {} } });
  expect(confirmation(offer, "Ні")?.discuss).toBeUndefined();
  expect(confirmation(offer, "Відкрий запит")?.review).toBe(true);
  // Anything else is a new phrase, never a consent.
  expect(confirmation(offer, "Так, але спершу розкажи про канал")).toBeUndefined();
  expect(confirmation(confirmation(offer, "так")!.next, "так")).toBeUndefined();
  expect(offerDiscussion(ask("Подумай про канал"), 1.25).reply).toContain("1 долара 25 центів");
});

it("sends to the model only what no local rule understood", () => {
  for (const phrase of ["Розкажи, чому небо синє", "Щось я сьогодні втомлений", "Порадь ідею для вихідних"]) expect(needsModel(ask(phrase)), phrase).toBe(true);
  for (const phrase of ["Створи курс про гори", "Відкрий YouTube", "Дай звіт про канали", "Привіт", "Обговоріть це втрьох", "Передай команді: нова обкладинка", "Запитай трьох ШІ про канал"]) expect(needsModel(ask(phrase)), phrase).toBe(false);
});
