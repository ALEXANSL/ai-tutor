import { expect, it } from "vitest";
import { splitDialogue, wholeSentences, withoutBrokenTail } from "./dialogue-turns";

const source = "Ви: Хочу спланувати день народження доньки. Спершу постав мені 3–5 запитань. ШІ: 1) Скільки їй років? 2) Де свято і скільки гостей? 3) Яка тема їй до вподоби? Ви: 1) 10 років. 2) Удома, 8 дітей. 3) Не знаю — запропонуй 3 теми. ШІ: Теми: детективний квест, кіновечір, наукова лабораторія.";

it("splits a chat into turns, numbered items on their own lines, the AI result as the last turn", () => {
  const turns = splitDialogue(source, "ШІ: таблиця на три години — зустріч гостей, квест, торт, ігри.")!;
  expect(turns.map(t => [t.speaker, t.user])).toEqual([["Ви", true], ["ШІ", false], ["Ви", true], ["ШІ", false], ["ШІ", false]]);
  expect(turns[1]!.text).toBe("1) Скільки їй років?\n2) Де свято і скільки гостей?\n3) Яка тема їй до вподоби?");
  expect(turns[3]!.text).toBe("Теми: детективний квест, кіновечір, наукова лабораторія.");
});

it("is not a dialogue: one speaker, a single label or a plain sentence", () => {
  expect(splitDialogue("ChatGPT: «Документи подати до кінця травня». А) Довіритися. Б) Перевірити.")).toBeNull();
  expect(splitDialogue("Ви: перший запит. Ви: другий запит.")).toBeNull();
  expect(splitDialogue("Просто приклад запиту без реплік.")).toBeNull();
});

it("cuts at whole sentences and drops a stored broken tail", () => {
  expect(wholeSentences("Перше речення. Друге речення довге", 25)).toBe("Перше речення.");
  expect(withoutBrokenTail(`${source} Далі — розкл`)).toBe(source);
  expect(withoutBrokenTail("Готове речення.")).toBe("Готове речення.");
});

it("keeps every line of the author's template (D-264)", () => {
  expect(wholeSentences("Назва:\r\n  Для кого:\n\nГодини   роботи:", 420)).toBe("Назва:\nДля кого:\nГодини роботи:");
  const checklist = "[ ] У папці лише index.html і фото\n[ ] Копія лежить окремо";
  expect(withoutBrokenTail(wholeSentences(checklist, 420))).toBe(checklist);
});

it("cuts at a line or a sentence, never inside a file name (D-264)", () => {
  expect(wholeSentences("Перше речення тут. Дай повний файл index.html негайно", 46)).toBe("Перше речення тут. Дай повний файл index.html…");
  expect(wholeSentences("- перше правило\n- друге правило\n- третє", 36)).toBe("- перше правило\n- друге правило");
});
