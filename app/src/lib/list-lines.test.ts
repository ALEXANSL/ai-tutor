import { describe, expect, it } from "vitest";
import { listLines } from "./list-lines";

describe("listLines", () => {
  it("breaks an inline checklist into lines", () => {
    expect(listLines("Документи: ☐ Паспорти — перевірити термін дії ☐ Страховка ☐ Квитки й бронювання"))
      .toBe("Документи:\n☐ Паспорти — перевірити термін дії\n☐ Страховка\n☐ Квитки й бронювання");
  });
  it("breaks an inline numbered list", () => {
    expect(listLines("Кроки: 1. Відкрийте чат. 2. Додайте файл. 3. Напишіть запит."))
      .toBe("Кроки:\n1. Відкрийте чат.\n2. Додайте файл.\n3. Напишіть запит.");
  });
  it("keeps ordinary text and existing lines", () => {
    expect(listLines("Пункт 7.3 договору, ціна 2. Без списку.")).toBe("Пункт 7.3 договору, ціна 2. Без списку.");
    expect(listLines("☐ Паспорт\n☐ Квитки")).toBe("☐ Паспорт\n☐ Квитки");
    expect(listLines("Один ✓ тут")).toBe("Один ✓ тут");
  });
});
