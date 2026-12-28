import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { registerCoreNavigation } from "@/core/registries/core-navigation";
import { parentNav } from "@/core/registries/navigation";
import { commands, destinations, findCommand } from "./jarvis-controls";

describe("local assistant controls", () => {
  it("resolves every visible button and keeps links inside parent routes", () => {
    for (const item of commands) expect(findCommand(item.label, "Зоря")).toEqual(item);
    for (const item of destinations) expect(item.href).toMatch(/^\/parent(?:\/[a-z-]+)?$/);
  });

  it("knows every menu section and names no page that is gone", () => {
    registerCoreNavigation();
    const known = destinations.map(item => item.href);
    expect(known).toEqual(expect.arrayContaining(parentNav.list().map(item => item.href)));
    for (const { href, about } of destinations) {
      expect(existsSync("src/app" + href + "/page.tsx"), href).toBe(true);
      expect(about).toMatch(/^Тут .+\.$/u);
    }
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
