import { describe, expect, it } from "vitest";
import type { SchoolEntry } from "./eschool";
import { searchCards } from "./handbook";
import { UKR_HANDBOOK, UKR_SECTIONS, ukrMatches, ukrStatuses } from "./ukr-handbook";
import { RULES } from "./ukr-rules";

const lesson = (lessonDate: string, topic: string) => ({ source: { lessonDate, topic, cancelled: false } }) as unknown as SchoolEntry;
const ids = (title: string) => ukrMatches(title).map(card => card.id);

describe("Ukrainian handbook", () => {
  it("has unique ids, known sections, short rules and even tables", () => {
    expect(new Set(UKR_HANDBOOK.map(card => card.id)).size).toBe(UKR_HANDBOOK.length);
    for (const card of UKR_HANDBOOK) {
      expect(UKR_SECTIONS.some(section => section.id === card.section)).toBe(true);
      expect(card.rule.length, card.id).toBeLessThanOrEqual(3);
      expect(card.example.length, card.id).toBeGreaterThan(0);
      for (const row of card.table?.rows ?? []) expect(row.length, card.id).toBe(card.table!.head.length);
      const text = [...card.rule, ...card.example, card.careful ?? ""];
      for (const line of text) expect(line.split("**").length % 2, line).toBe(1);
      expect(text.join(" "), card.id).not.toMatch(/§|параграф|підручник|стор\.|сторінк/i);
    }
  });
  it("links cards and trainer rules both ways", () => {
    for (const card of UKR_HANDBOOK) if (card.trainer) expect(RULES.some(rule => rule.id === card.trainer), card.id).toBe(true);
    for (const rule of RULES) expect(UKR_HANDBOOK.some(card => card.id === rule.card), rule.id).toBe(true);
  });
  it("recognises diary topics", () => {
    expect(ids("Велика буква та лапки у власних назвах")).toEqual(["capital"]);
    expect(ids("Іменники спільного роду")).toEqual(["gender"]);
    expect(ids("Незмінювані іменники та їх рід")).toEqual(["indeclinable"]);
    expect(ids("Поділ іменників на відміни й групи")).toEqual(["declension"]);
    expect(ids("Відмінювання іменників ІІ відміни. Закінчення -а(-я), -у(-ю) в родовому відмінку")).toEqual(["decl-2", "genitive"]);
    expect(ids("Іменники І відміни")).toEqual(["decl-1"]);
    expect(ids("Іменники ІІІ відміни")).toEqual(["third"]);
    expect(ids("Написання не з іменниками")).toEqual(["ne-noun"]);
    expect(ids("Морфологічний аналіз іменника")).toEqual(["noun-analysis"]);
    expect(ids("Ступені порівняння прикметників")).toEqual(["degrees"]);
    expect(ids("Літературний диктант")).toEqual([]);
  });
  it("marks passed, current and next topics by the diary", () => {
    const statuses = ukrStatuses([lesson("2026-12-15", "Іменники ІІІ відміни"), lesson("2026-12-18", "Морфологічний аналіз іменника"), lesson("2027-02-01", "Ступені порівняння прикметників")], "2026-12-26")!;
    expect(statuses).toMatchObject({ gender: "past", "noun-analysis": "now", degrees: "ahead", apostrophe: "past" });
    expect(ukrStatuses([], "2026-12-26")).toBeNull();
  });
  it("finds a card by the start of a word", () => {
    expect(searchCards(UKR_HANDBOOK, UKR_SECTIONS, "апостроф")[0]?.id).toBe("apostrophe");
    expect(searchCards(UKR_HANDBOOK, UKR_SECTIONS, "ножиці").map(card => card.id)).toContain("number");
  });
});
