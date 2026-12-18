import { describe, expect, it } from "vitest";
import { speechText } from "./speech";

describe("speechText (D-147)", () => {
  it("says file names, formats and brands the way a Ukrainian teacher does", () => {
    expect(speechText("Файл називається кіт.jpg. Стираєш «jpg» і пишеш «mp3».")).toBe("Файл називається кіт крапка джейпег. Стираєш «джейпег» і пишеш «ем-пе-три».");
    expect(speechText("Найчастіше там стоїть MP4, а є ще AVI і WAV.")).toBe("Найчастіше там стоїть ем-пе-чотири, а є ще ей-ві-ай і вейв.");
    expect(speechText("Якщо в кінці назви стоїть .mp4, файл відкриється?")).toBe("Якщо в кінці назви стоїть крапка ем-пе-чотири, файл відкриється?");
    expect(speechText("Бери USB-кабель і спитай Google Gemini.")).toBe("Бери ю-ес-бі-кабель і спитай гугл джеміні.");
    expect(speechText("Ти почуєш слово БЖД — безпека життєдіяльності.")).toBe("Ти почуєш слово бе-же-де — безпека життєдіяльності.");
  });
  it("spells unknown short Latin abbreviations and keeps ordinary words", () => {
    expect(speechText("Програма XYZ працює")).toBe("Програма екс-вай-зед працює.");
    expect(speechText("Ес — це одна літера, а ВІН — займенник.")).toBe("Ес — це одна літера, а ВІН — займенник.");
  });
  it("leaves English sentences of a language lesson to the voice", () => {
    const english = "Послухай: I have an apple. My name is Anna. What is your name?";
    expect(speechText(english)).toBe(english);
  });
  it("ends with a sentence mark so the last word is not clipped", () => {
    expect(speechText("Готова? Тоді рушаймо")).toBe("Готова? Тоді рушаймо.");
  });
});

describe("speechText: ШІ (D-229)", () => {
  it("says «штучний інтелект» in Ukrainian and keeps English as is", () => {
    expect(speechText("Як прибрати воду з відповідей ШІ.")).toBe("Як прибрати воду з відповідей штучного інтелекту.");
    expect(speechText("Ask the AI.", true)).toBe("Ask the AI.");
  });
});
