import { expect, it } from "vitest";
import { splitChoices } from "./choice-options";

it("splits a situation into the question and its options", () => {
  const out = splitChoices("Лист учителю: зміст підходить, але задовгий і надто офіційний. А) Новий чат, запит заново. Б) У тому ж чаті: «Залиш зміст, скороти до 80 слів, тон теплий». В) Надіслати як є.");
  expect(out).toEqual({ stem: "Лист учителю: зміст підходить, але задовгий і надто офіційний.", options: [
    { letter: "А", text: "Новий чат, запит заново." },
    { letter: "Б", text: "У тому ж чаті: «Залиш зміст, скороти до 80 слів, тон теплий»." },
    { letter: "В", text: "Надіслати як є." },
  ] });
});
it("reads Latin letters and numbers, and leaves plain text alone", () => {
  expect(splitChoices("Pick one:\nA) Yes\nB) No")?.options.map(o => o.text)).toEqual(["Yes", "No"]);
  expect(splitChoices("1) Відкрийте чат 2) Вставте запит")?.stem).toBe("");
  expect(splitChoices("Просто речення з однією буквою А) і все")).toBeNull();
  expect(splitChoices("Звичайний приклад запиту без варіантів.")).toBeNull();
});
