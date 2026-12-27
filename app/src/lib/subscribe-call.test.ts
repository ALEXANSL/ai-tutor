import { describe, expect, it } from "vitest";
import { BANNER_AFTER_SECONDS, bannerSlide, subscribeUrl, subscribeWords } from "./subscribe-call";
import { outroSlide } from "./deck-opening";
import { adultShortDescription, shortDescription } from "./youtube-short";
import { ADULT_FOOTER, ADULT_FOOTER_EN, moduleDescription, withAuthorNote, withModuleChapters, withModuleFooter } from "./course-youtube";
import { SUBSCRIBE_LINE, withChapters } from "./youtube-metadata";
import { publicTextProblem } from "./youtube-public-text";

const deck = (...seconds: number[]) => seconds.map(s => ({ narration: "а".repeat(s * 14) }));

describe("D-260 asking viewers to subscribe", () => {
  it("puts one banner after the first minute, never on the title or the last slide", () => {
    expect(bannerSlide(deck(10, 30, 30, 30, 30, 12))).toBe(3);
    expect(bannerSlide(deck(BANNER_AFTER_SECONDS + 5, 30, 40))).toBe(1);
    expect(bannerSlide(deck(10, 100, 12))).toBeNull();
    // A slide too short to hold the banner passes it on.
    expect(bannerSlide(deck(10, 55, 5, 40, 30))).toBe(3);
  });
  it("adds no banner to a short video", () => expect(bannerSlide(deck(10, 30, 30, 20, 12))).toBeNull());
  it("speaks the viewer's language on the banner and at the end", () => {
    expect(subscribeWords({ audience: "adult", language: "en" }).button).toBe("Subscribe");
    expect(outroSlide().narration).toContain("підпишись на канал або попроси про це батьків");
    expect(outroSlide({ audience: "adult" }).narration).toContain("підпишіться на канал");
    expect(outroSlide({ audience: "adult", language: "en" }).narration).toContain("subscribe to the channel");
    expect(outroSlide({ audience: "adult", news: {} }).narration).toContain("Підпишіться");
  });
  it("gives each channel its own link and passes the public-text gate", () => {
    const adult = adultShortDescription({ hook: "Як писати запит", module: "Перший запит", course: "ChatGPT", channelUrl: "https://www.youtube.com/@AI-TUTOR-EDU", feedback: "aitutorua@gmail.com" });
    const kids = shortDescription({ hook: "Чому дме вітер", lessonTitle: "Вітер", subject: "Географія", grade: 6 });
    expect(adult).toContain(subscribeUrl("AI-TUTOR-EDU"));
    expect(kids).toContain(subscribeUrl("AI-TUTOR-UA"));
    for (const text of [adult, kids, ADULT_FOOTER, SUBSCRIBE_LINE]) expect(publicTextProblem(text, "description")).toBeNull();
    expect(publicTextProblem(ADULT_FOOTER_EN, "description", [], true)).toBeNull();
  });
  it("updates the old subscribe lines of published videos once", () => {
    const uk = withAuthorNote("Про модуль. Підписуйтеся на канал, щоб не пропустити наступні модулі: скоро тут буде багато цікавого.");
    const en = withAuthorNote("About. Subscribe so you don't miss the next modules: much more is coming soon.");
    for (const text of [uk, en]) { expect(text).toContain("sub_confirmation=1"); expect(withAuthorNote(text)).toBe(text); }
  });
  it("keeps the footer whole when chapters are long, and puts it back where it was cut", () => {
    const bytes = (t: string) => new TextEncoder().encode(t).length;
    const chapters = `Розділи уроку:\n${Array.from({ length: 42 }, (_, i) => `${String(i).padStart(2, "0")}:00 Розділ про щось корисне ${i}`).join("\n")}`;
    for (const requests of [5, 8]) {
      const slides = Array.from({ length: requests }, (_, i) => ({ takeaway: `Висновок ${i}`, example: { kind: "text", language: "запит", source: `Склади план номер ${i} на тиждень ${"із простими кроками ".repeat(6)}` } }));
      const whole = moduleDescription({ title: "Модуль 3. Покупки", course: "ChatGPT", slides });
      const fresh = withModuleChapters(whole, chapters);
      const cut = withChapters(whole, chapters);
      expect(cut).not.toContain(ADULT_FOOTER);
      const fixed = withModuleFooter(cut);
      for (const text of [fresh, fixed]) {
        expect(text).toContain(ADULT_FOOTER);
        expect(text).toContain("00:00 Розділ");
        expect(text.startsWith("Модуль 3. Покупки")).toBe(true);
        expect(text.match(/Канал AI Tutor Edu:/gu)).toHaveLength(1);
        expect(bytes(text)).toBeLessThanOrEqual(4800);
        expect(withModuleFooter(text)).toBe(text);
      }
    }
    expect(withModuleFooter(`Урок.\n…\n\n${chapters}`)).toBe(`Урок.\n…\n\n${chapters}`);
  });
  it("joins the shortest chapters when they do not fit beside the footer", () => {
    const line = (i: number) => `${String(i).padStart(2, "0")}:${i % 2 ? "20" : "00"} Практичний приклад ${i}: як покращити свої запити до штучного інтелекту`;
    const chapters = `Розділи уроку:\n00:00 Вступ\n${Array.from({ length: 34 }, (_, i) => line(i + 1)).join("\n")}`;
    const whole = moduleDescription({ title: "Модуль 3. Покупки", course: "ChatGPT", slides: Array.from({ length: 6 }, (_, i) => ({ takeaway: `Важливий висновок номер ${i}` })) });
    const text = withModuleChapters(whole, chapters);
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(4800);
    expect(text.startsWith("Модуль 3. Покупки")).toBe(true);
    expect(text).toContain("• Важливий висновок номер 0");
    expect(text).toContain("00:00 Вступ");
    expect(text).toContain(line(34));
    expect(text).toContain(ADULT_FOOTER);
    expect(withModuleFooter(withChapters(whole, chapters))).toContain(ADULT_FOOTER);
  });
});
