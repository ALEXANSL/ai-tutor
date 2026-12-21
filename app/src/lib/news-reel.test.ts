import { describe, expect, it } from "vitest";
import {
  captionChunks, cardTimeline, countUp, reelDescriptionEn, reelScriptSchema, scriptProblems, sourceLine, weekLabelEn, wordsFromAlignment,
  type ReelCard, type ReelScript,
} from "./news-reel";
import { assertPublicText } from "./youtube-public-text";

const card = (over: Partial<ReelCard> = {}): ReelCard => ({
  id: "c", newsIndex: 1, layout: "headline", voice: "Нова модель вийшла цього тижня.", kicker: "Новина", title: "Нова модель", number: "", label: "", items: [], sfx: "whoosh", ...over,
});
const script = (over: Partial<ReelScript> = {}): ReelScript => ({
  title: "Новини штучного інтелекту за тиждень",
  order: [2, 1],
  headlines: ["Перша", "Друга"],
  cards: [
    card({ id: "hook", newsIndex: 0 }),
    card({ id: "a1", newsIndex: 1 }), card({ id: "a2", newsIndex: 1, layout: "bigNumber", number: "18 000", label: "користувачів" }),
    card({ id: "b1", newsIndex: 2, layout: "list", items: ["перше", "друге"] }),
  ],
  factMap: [],
  ...over,
});

describe("AI news reel script checks (D-250)", () => {
  it("accepts a well-formed script", () => {
    expect(reelScriptSchema.safeParse(script()).success).toBe(true);
    expect(scriptProblems(script(), 2)).toEqual([]);
  });

  it("finds a missing hook, a wrong order, a news without cards and a news told twice apart", () => {
    const bad = script({
      order: [1, 1],
      cards: [card({ id: "a1", newsIndex: 1 }), card({ id: "b1", newsIndex: 3 }), card({ id: "a2", newsIndex: 1 }), card({ id: "x", newsIndex: 1 })],
    });
    const problems = scriptProblems(bad, 2).join("\n");
    expect(problems).toContain("хуком");
    expect(problems).toContain("order");
    expect(problems).toContain("Новина 2 не має");
    expect(problems).toContain("новину 3");
    expect(problems).toContain("повертається");
  });

  it("finds empty number/list cards, «ШІ» in the voice, duplicate ids and too much voice", () => {
    const bad = script({
      cards: [
        card({ id: "hook", newsIndex: 0, voice: "ШІ цього тижня" }),
        card({ id: "a1", newsIndex: 1, layout: "bigNumber" }), card({ id: "a1", newsIndex: 1, layout: "compare", items: ["було → стало"] }),
        card({ id: "b1", newsIndex: 2, voice: "слово ".repeat(200) }),
      ],
    });
    const problems = scriptProblems(bad, 2).join("\n");
    expect(problems).toContain("bigNumber без числа");
    expect(problems).toContain("compare потребує");
    expect(problems).toContain("«ШІ»");
    expect(problems).toContain("повторюються");
    expect(problems).toContain("забагато");
  });
});

describe("AI news reel timing and captions (D-250)", () => {
  const alignment = (text: string, step = 0.1) => ({
    characters: [...text],
    character_start_times_seconds: [...text].map((_, i) => i * step),
    character_end_times_seconds: [...text].map((_, i) => (i + 1) * step),
  });

  it("turns character timings into words and glues a lone dash to the word before", () => {
    const words = wordsFromAlignment(alignment("Привіт — це тест"));
    expect(words.map(w => w.word)).toEqual(["Привіт —", "це", "тест"]);
    expect(words[0]!.start).toBe(0);
    expect(words[0]!.end).toBeCloseTo(0.8);
    expect(words[2]!.start).toBeCloseTo(1.2);
  });

  it("splits captions into short chunks and breaks at sentence ends", () => {
    const words = wordsFromAlignment(alignment("Один два три чотири. П'ять надзвичайнодовгеслово"));
    const chunks = captionChunks(words).map(c => c.map(w => w.word).join(" "));
    expect(chunks[0]).toBe("Один два три");
    expect(chunks[1]).toBe("чотири.");
    for (const c of chunks.slice(0, -1)) expect(c.length).toBeLessThanOrEqual(20);
  });

  it("gives every card at least 1.6 s and lays them end to end", () => {
    const t = cardTimeline([{ card: card(), voiceSeconds: 0.5, words: [] }, { card: card(), voiceSeconds: 3, words: [] }]);
    expect(t[0]!.duration).toBe(1.6);
    expect(t[1]!.start).toBe(1.6);
    expect(t[1]!.duration).toBeCloseTo(3.25);
  });

  it("counts figures up and keeps their format", () => {
    expect(countUp("18 000", 1)).toBe("18 000");
    expect(countUp("18 000", 0)).toBe("0");
    expect(countUp("6,8 млн $", 1)).toBe("6,8 млн $");
    expect(countUp("$2.5B", 1)).toBe("$2.5B");
    expect(countUp("GPT-6", 0.3)).toBe("GPT-6");
    expect(countUp("нуль", 0.5)).toBe("нуль");
  });

  it("shows the source host and date on cards", () => {
    expect(sourceLine("https://www.anthropic.com/news/x", "2026-12-14")).toBe("anthropic.com · 14.12.2026");
    expect(sourceLine("not a url", "")).toBe("not a url");
  });
});

describe("AI news English edition (D-250)", () => {
  it("names the week in English", () => {
    expect(weekLabelEn("2026-12-14", "2026-12-20")).toBe("14–20 December 2026");
    expect(weekLabelEn("2026-12-28", "2027-01-03")).toBe("28 December – 3 January 2027");
  });

  it("writes a description that passes the public-text gate with only the source links", () => {
    const sources = [
      { sourceName: "Anthropic News", sourceUrl: "https://www.anthropic.com/news/memory" },
      { sourceName: "Google Blog", sourceUrl: "https://blog.google/products/gemini/live/" },
    ];
    const description = reelDescriptionEn("14–20 December 2026", ["Claude gets memory", "Gemini translates live"], sources, "https://www.youtube.com/@AI-TUTOR-EDU", "aitutorua@gmail.com");
    for (const s of sources) expect(description).toContain(s.sourceUrl);
    expect(() => assertPublicText({ description, allowedLinks: sources.map(s => s.sourceUrl), aiCourse: true })).not.toThrow();
    expect(() => assertPublicText({ description: `${description}\nhttps://evil.example/x`, allowedLinks: sources.map(s => s.sourceUrl), aiCourse: true })).toThrow();
  });
});
