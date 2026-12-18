import { expect, test } from "vitest";
import { splitTable } from "./text-table";

test("an AI answer with a pipe table becomes rows and a note", () => {
  const t = splitTable("ШІ: Ідея | Ціна | Де шукати | Ризик\nТермокухоль | орієнтир, звірте | магазини посуду | не той об’єм\nКарта маршрутів | орієнтир, звірте | книгарні | не той регіон\nЦіни орієнтовні, перевірте на сайті продавця.");
  expect(t?.label).toBe("ШІ");
  expect(t?.rows).toHaveLength(3);
  expect(t?.rows[0]).toEqual(["Ідея", "Ціна", "Де шукати", "Ризик"]);
  expect(t?.note).toBe("Ціни орієнтовні, перевірте на сайті продавця.");
});

test("markdown separators are skipped; plain text is not a table", () => {
  expect(splitTable("| A | B |\n|---|---|\n| 1 | 2 |")?.rows).toEqual([["A", "B"], ["1", "2"]]);
  expect(splitTable("Просто текст | з рискою")).toBeNull();
  expect(splitTable("A | B\nрядок без колонок")).toBeNull();
  expect(splitTable("A | B | C\n1 | 2")).toBeNull();
});
