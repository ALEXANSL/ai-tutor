import { describe, expect, it } from "vitest";
import { commands, destinations, findCommand } from "./jarvis-controls";

describe("local assistant controls", () => {
  it("resolves every visible button and keeps links inside parent routes", () => {
    for (const item of commands) expect(findCommand(item.label, "Зоря")).toEqual(item);
    for (const item of destinations) expect(item.href).toMatch(/^\/parent(?:\/[a-z-]+)?$/);
  });

  it("accepts a chosen name, dictation punctuation and Ukrainian aliases", () => {
    expect(findCommand("  Зоря, відкрий   Ютуб! ", "Зоря")).toMatchObject({ href: "/parent/youtube" });
    expect(findCommand("Покажи бібліотеку.", "Луна")).toMatchObject({ href: "/parent/catalog" });
    expect(findCommand("Увімкни темну тему", "Луна")).toMatchObject({ action: "dark" });
    expect(findCommand("Вниз", "Луна")).toMatchObject({ action: "bottom" });
  });

  it("does not turn a negative, compound, external or paid request into an action", () => {
    for (const text of ["", "Не відкривай YouTube", "Відкрий YouTube і опублікуй", "Відкрий https://example.org",
      "Видали уроки", "Сплати", "Почни генерацію", "Відкрий /parent/settings"]) {
      expect(findCommand(text, "Луна")).toBeUndefined();
    }
  });
});
