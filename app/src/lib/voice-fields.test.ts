// @vitest-environment jsdom
import { expect, it } from "vitest";
import { appendNote, noteFrom } from "./voice-fields";

it("only appends to the selected episode without submitting", () => {
  document.body.innerHTML = '<form><textarea data-mia-episode="1" maxlength="100">Перший</textarea><textarea data-mia-episode="2" maxlength="100">Другий</textarea></form>';
  const fields = document.querySelectorAll("textarea");
  expect(appendNote(noteFrom("Зауваження до сценарію: коротше")!)).toContain("Уточни");
  appendNote(noteFrom("Додай коментар до серії 2: коротше")!);
  expect(fields[0]!.value).toBe("Перший");
  expect(fields[1]!.value).toBe("Другий\nкоротше");
  expect(noteFrom("Не додавай коментар до серії 2: коротше")).toBeNull();
  document.body.replaceChildren();
});

it("reveals nested editors and leaves saving to the parent", () => {
  document.body.innerHTML = '<details><details><textarea data-mia-episode="2"></textarea></details></details>';
  try {
    expect(appendNote(noteFrom("Коментар до серії два: коротше")!)).toContain("Зберегти");
    expect(document.querySelectorAll("details[open]")).toHaveLength(2);
    expect(document.querySelector("textarea")!.value).toBe("коротше");
  } finally { document.body.replaceChildren(); }
});
