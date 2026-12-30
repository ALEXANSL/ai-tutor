import { describe, expect, it } from "vitest";
import {
  acceptVerdict, acceptWebVerdict, issueTitle, keepFoundCandidates, lastFullWeek, lastSevenDays, NEWS_PLAYLIST_ABOUT, newsDescription, newsLinks, newsTags, pageText, quoteOnPage, safeSourceUrl,
  weekLabel, weeklyIssueDue, type NewsCandidate, type VerifiedNews,
} from "./ai-news";
import { assertPublicText, publicTextProblem } from "./youtube-public-text";

const TZ = "Europe/Kyiv";
const week = { start: "2026-12-07", end: "2026-12-13", label: weekLabel("2026-12-07", "2026-12-13") };
const candidate = (over: Partial<NewsCandidate> = {}): NewsCandidate => ({
  headline: "Claude отримав нову функцію пам’яті", what: "Anthropic додала пам’ять для всіх платних користувачів Claude.", why: "Не треба щоразу пояснювати контекст.",
  category: "feature", company: "Anthropic", date: "2026-12-09", sourceUrl: "https://www.anthropic.com/news/memory", sourceName: "Новини Anthropic", sourceKind: "official", ...over,
});
const page = "Today we are bringing memory to all paid Claude plans. Claude can now remember your projects and preferences across conversations. Published December 9, 2026.";

describe("AI news week (D-237)", () => {
  it("names the last full Monday–Sunday week in Kyiv and the seven days for a manual run", () => {
    expect(lastFullWeek(new Date("2026-12-14T08:00:00Z"), TZ)).toEqual({ start: "2026-12-07", end: "2026-12-13", label: "7–13 грудня 2026" });
    expect(lastFullWeek(new Date("2026-12-19T12:00:00Z"), TZ).end).toBe("2026-12-13");
    expect(lastSevenDays(new Date("2026-12-19T12:00:00Z"), TZ)).toMatchObject({ start: "2026-12-13", end: "2026-12-19" });
    expect(weekLabel("2026-12-29", "2027-01-04")).toBe("29 грудня 2026 – 4 січня 2027");
    expect(weekLabel("2026-11-30", "2026-12-06")).toBe("30 листопада – 6 грудня 2026");
    expect(issueTitle(week)).toBe("Новини ШІ за тиждень: 7–13 грудня 2026");
  });

  it("starts the weekly issue on Monday from 09:00 Kyiv (or Tuesday), once", () => {
    expect(weeklyIssueDue(new Date("2026-12-14T06:30:00Z"), null, TZ)).toBe(false); // 08:30 Kyiv
    expect(weeklyIssueDue(new Date("2026-12-14T07:30:00Z"), null, TZ)).toBe(true);
    expect(weeklyIssueDue(new Date("2026-12-15T10:00:00Z"), "2026-12-07T08:00:00Z", TZ)).toBe(true);
    expect(weeklyIssueDue(new Date("2026-12-15T10:00:00Z"), "2026-12-14T08:00:00Z", TZ)).toBe(false);
    expect(weeklyIssueDue(new Date("2026-12-16T10:00:00Z"), null, TZ)).toBe(false);
  });
});

describe("AI news sources and checks (D-237)", () => {
  it("keeps only https pages the search returned, no social networks, no duplicates", () => {
    const kept = keepFoundCandidates([
      candidate(),
      candidate({ headline: "Те саме ще раз", sourceUrl: "https://anthropic.com/news/memory/?utm_source=openai" }),
      candidate({ headline: "Не знайдено пошуком", sourceUrl: "https://openai.com/index/invented" }),
      candidate({ headline: "З YouTube", sourceUrl: "https://www.youtube.com/watch?v=x" }),
      candidate({ headline: "Без дати", sourceUrl: "https://blog.google/x", date: "грудень" }),
    ], [{ url: "https://www.anthropic.com/news/memory" }, { url: "https://www.youtube.com/watch?v=x" }, { url: "https://blog.google/x" }]);
    expect(kept.map(k => k.headline)).toEqual(["Claude отримав нову функцію пам’яті"]);
    expect(safeSourceUrl("http://example.com")).toBeNull();
    expect(safeSourceUrl("https://127.0.0.1/a")).toBeNull();
    expect(safeSourceUrl("https://localhost/a")).toBeNull();
  });

  it("accepts an item only with a word-for-word quote found on the page and a date in the week", () => {
    const verdict = { verdict: "confirmed" as const, headline: "Claude запам’ятовує проєкти в платних планах", publishedDate: "2026-12-09", quotes: ["Claude can now remember your projects and preferences across conversations."], facts: "Пам’ять доступна в усіх платних планах Claude.", problems: "" };
    expect(acceptVerdict(candidate(), verdict, week, page)).toHaveProperty("ok");
    expect(acceptVerdict(candidate(), { ...verdict, quotes: ["Claude now remembers everything forever for free users."] }, week, page)).toHaveProperty("dropped");
    expect(acceptVerdict(candidate(), { ...verdict, publishedDate: "2026-11-20" }, week, page)).toHaveProperty("dropped");
    expect(acceptVerdict(candidate(), { ...verdict, verdict: "not_confirmed" }, week, page)).toHaveProperty("dropped");
    // Codex review #391: partly confirmed is dropped; the date must come from the page; only checked text goes on.
    expect(acceptVerdict(candidate(), { ...verdict, verdict: "partly" }, week, page)).toHaveProperty("dropped");
    expect(acceptVerdict(candidate(), { ...verdict, publishedDate: "" }, week, page)).toHaveProperty("dropped");
    const ok = acceptVerdict(candidate(), verdict, week, page);
    expect("ok" in ok && ok.ok.headline).toBe("Claude запам’ятовує проєкти в платних планах");
    expect("ok" in ok && ok.ok.why).toBe("");
    expect(quoteOnPage("Claude can now remember your projects", "x Claude  can now remember your projects y")).toBe(true);
    expect(quoteOnPage("short", page)).toBe(false);
  });

  const confirmed = { verdict: "confirmed" as const, headline: "Claude запам’ятовує проєкти", publishedDate: "2026-12-09", quotes: ["Claude can now remember your projects and preferences across conversations."], facts: "Пам’ять доступна в усіх платних планах Claude.", problems: "" };
  const article = candidate({ sourceUrl: "https://www.anthropic.com/news/memory?id=42" });
  it("accepts web evidence for the cited article, ignoring only URL normalization and known tracking keys", () => {
    expect(acceptWebVerdict(article, confirmed, week, [
      { url: "https://anthropic.com/news/memory/?id=42&utm_source=search&trk=public_post_comment-text&gclid=fake&fbclid=fake&ref_src=fake#details" },
    ])).toMatchObject({ ok: { method: "web", sourceUrl: article.sourceUrl } });
    const tracked = candidate({ sourceUrl: article.sourceUrl + "&trk=public_post_comment-text" });
    expect(acceptWebVerdict(tracked, confirmed, week, [{ url: article.sourceUrl }])).toHaveProperty("ok");
    expect(keepFoundCandidates([tracked, article], [{ url: article.sourceUrl }])).toHaveLength(1);
  });

  it.each([
    "https://evil-anthropic.com/news/memory?id=42",
    "https://anthropic.com.evil.example/news/memory?id=42",
    "https://other.anthropic.com/news/memory?id=42",
    "https://anthropic.com/news/other?id=42",
    "https://anthropic.com/news/memory?id=43",
    "https://anthropic.com/news/memory?id=43&trk=public_post_comment-text",
    "https://anthropic.com/news/memory?id=42&edition=other",
    "https://anthropic.com/news/memory",
    "http://anthropic.com/news/memory?id=42",
    ["https://user:password", "anthropic.com/news/memory?id=42"].join("@"),
    "https://anthropic.com:8443/news/memory?id=42",
    "not a URL",
  ])("rejects unrelated or unsafe web evidence: %s", url => {
    expect(acceptWebVerdict(article, confirmed, week, [{ url }])).toHaveProperty("dropped");
    expect(keepFoundCandidates([article], [{ url }])).toEqual([]);
  });

  it("fails closed with no citations or an unconfirmed verdict, even if another citation matches", () => {
    expect(acceptWebVerdict(article, confirmed, week, undefined)).toHaveProperty("dropped");
    expect(acceptWebVerdict(article, confirmed, week, [])).toHaveProperty("dropped");
    expect(acceptWebVerdict(article, { ...confirmed, verdict: "partly" }, week, [{ url: article.sourceUrl }])).toHaveProperty("dropped");
    expect(acceptWebVerdict(article, confirmed, week, [{ url: "https://evil-anthropic.com/" }, { url: article.sourceUrl }])).toHaveProperty("ok");
  });

  it("reads the visible text of a page", () => {
    expect(pageText("<html><script>var a=1</script><style>p{}</style><p>Hello&nbsp;world &amp; AI</p><div>Next</div></html>")).toBe("Hello world & AI\nNext");
  });
});

describe("AI news public texts (D-237)", () => {
  const items: VerifiedNews[] = [
    { ...candidate(), facts: "Anthropic додала пам’ять для всіх платних планів Claude. Вона запам’ятовує проєкти й уподобання.", quotes: ["Claude can now remember your projects"], publishedDate: "2026-12-09", method: "page" },
    { ...candidate({ headline: "Gemini навчився перекладати голос наживо", company: "Google", sourceUrl: "https://blog.google/products/gemini/live-translate/", sourceName: "Блог Google" }), facts: "Google додала переклад голосу в реальному часі в Gemini.", quotes: ["live translation"], publishedDate: "2026-12-10", method: "web" },
  ];

  it("lists the primary sources, passes the public-text gate only with those links", () => {
    const description = newsDescription(week, items);
    expect(description).toContain("https://www.anthropic.com/news/memory");
    expect(description).toContain("https://blog.google/products/gemini/live-translate/");
    expect(publicTextProblem(description)).toBe("посилання на сторонній сайт");
    expect(publicTextProblem(description, "description", newsLinks(items))).toBeNull();
    expect(() => assertPublicText({ description, allowedLinks: newsLinks(items) })).not.toThrow();
    expect(() => assertPublicText({ description: `${description}\nhttps://evil.example/x`, allowedLinks: newsLinks(items) })).toThrow();
    expect(new TextEncoder().encode(description).length).toBeLessThan(4000);
    expect(publicTextProblem(NEWS_PLAYLIST_ABOUT)).toBeNull();
  });

  it("keeps every item's source link even in a long issue (Codex review #391)", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...items[0]!, headline: `Довгий заголовок новини номер ${i + 1} про штучний інтелект і нові функції`,
      facts: "Дуже довгий опис підтверджених фактів новини українською мовою, який займає багато місця в описі відео. ".repeat(4), sourceUrl: `https://www.anthropic.com/news/item-${i + 1}-with-a-long-address` }));
    const description = newsDescription(week, many);
    for (const item of many) expect(description).toContain(item.sourceUrl);
    expect(new TextEncoder().encode(description).length).toBeLessThan(4200);
  });

  it("never publishes a headline that would fail the gate", () => {
    const bad = { ...items[0]!, headline: "Створи 5 промптів для сценарію" };
    expect(newsDescription(week, [bad, items[1]!])).not.toContain("Створи 5");
  });

  it("makes safe tags with the companies", () => {
    const tags = newsTags(items);
    expect(tags).toContain("Anthropic");
    expect(tags).toContain("Google");
    expect(tags.join(",").length).toBeLessThanOrEqual(450);
  });
});
