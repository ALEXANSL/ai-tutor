import { describe, expect, it } from "vitest";
import { publicLessonName, cleanHook, fallbackPick, shortBusy, shortCandidates, shortDescription, shortTitle, validPick } from "./youtube-short";
import { publicTextProblem } from "./youtube-public-text";

const words = (seconds: number) => "а".repeat(seconds * 14);
const lesson = [
  { heading: "Титул", narration: words(10), cover: true as const },
  { heading: "Піраміди", narration: words(20) },
  { heading: "Як будували", narration: words(25) },
  { heading: "Дуже довгий", narration: words(90) },
  { heading: "Фараон", narration: words(30) },
  { heading: "Підсумок", narration: words(20) },
];

describe("YouTube Short from a lesson (D-211)", () => {
  it("never offers the title slide, the closing summary or a slide too long for a Short", () => {
    expect(shortCandidates(lesson).map(c => c.index)).toEqual([1, 2, 4]);
  });

  it("accepts 1–3 consecutive slides within the length limits and nothing tried before", () => {
    const c = shortCandidates(lesson);
    expect(validPick([2, 1], c)).toEqual([1, 2]);
    expect(validPick([1, 2], c, [[1, 2]])).toBeNull();
    expect(validPick([2, 4], c)).toBeNull();
    expect(validPick([0], c)).toBeNull();
    expect(validPick([], c)).toBeNull();
  });

  it("falls back to the run nearest 45 s, and to another one after «Інший фрагмент»", () => {
    const c = shortCandidates(lesson);
    const first = fallbackPick(c)!;
    expect(first).toEqual([1, 2]);
    const second = fallbackPick(c, [first])!;
    expect(second).not.toEqual(first);
    expect(fallbackPick([], [])).toBeNull();
  });

  it("keeps the hook short and clean, else uses the slide heading", () => {
    expect(cleanHook("«Чому піраміди стоять 4500 років?»", "x")).toBe("Чому піраміди стоять 4500 років?");
    expect(cleanHook("Урок 5", "Як будували піраміди")).toBe("Як будували піраміди");
    expect(cleanHook("", "Як будували піраміди")).toBe("Як будували піраміди");
  });

  it("titles the Short with #shorts and passes the public-text gate", () => {
    const title = shortTitle("Чому піраміди стоять 4500 років?");
    expect(title).toBe("Чому піраміди стоять 4500 років? #shorts");
    expect(title.length).toBeLessThanOrEqual(100);
    expect(publicTextProblem(title, "title")).toBeNull();
    const description = shortDescription({ hook: "Чому піраміди стоять 4500 років?", lessonTitle: "Урок 3. Єгипетські піраміди", subject: "Історія", grade: 6, lessonVideoId: "abc123" });
    expect(description).toContain("https://youtu.be/abc123");
    expect(description).not.toMatch(/Урок 3/);
    expect(publicTextProblem(description)).toBeNull();
    const noVideo = shortDescription({ hook: "Хук", lessonTitle: "Тема", subject: null, grade: null, channelUrl: "https://www.youtube.com/@AI-TUTOR-UA" });
    expect(noVideo).toContain("https://www.youtube.com/@AI-TUTOR-UA");
    expect(publicTextProblem(noVideo)).toBeNull();
  });

  it("is busy while planned, rendered or uploaded", () => {
    expect(shortBusy(null)).toBe(false);
    expect(shortBusy({ state: "rendering", slides: [], hook: "", title: "", at: "" })).toBe(true);
    expect(shortBusy({ state: "ready", slides: [1], hook: "", title: "", at: "", youtube: { state: "pending" } })).toBe(true);
    expect(shortBusy({ state: "ready", slides: [1], hook: "", title: "", at: "", youtube: { state: "ready", videoId: "x" } })).toBe(false);
  });
});

describe("Shorts made by the team itself (D-214)", () => {
  it("counts only this week's Shorts toward the limit", async () => {
    const { shortsThisWeek, withShortUpload, SHORT_WEEKLY_CAP } = await import("./youtube-short");
    const now = Date.parse("2026-12-17T12:00:00Z");
    const list = withShortUpload(["2026-12-01T10:00:00Z", "2026-12-15T10:00:00Z"], now);
    expect(shortsThisWeek(list, now)).toBe(2);
    expect(SHORT_WEEKLY_CAP).toBeGreaterThan(0);
  });

  it("picks the best-rated lessons for the first Shorts, at most two per subject", async () => {
    const { backfillLessons } = await import("./youtube-short");
    const lessons = [
      { id: "a", subjectId: "hist", score: 24, at: "2026-12-10" },
      { id: "b", subjectId: "hist", score: 23, at: "2026-12-11" },
      { id: "c", subjectId: "hist", score: 23, at: "2026-12-12" },
      { id: "d", subjectId: "geo", score: 20, at: "2026-12-12" },
    ];
    expect(backfillLessons(lessons, 3).map(l => l.id)).toEqual(["a", "c", "d"]);
    expect(backfillLessons(lessons, 10).map(l => l.id)).toEqual(["a", "c", "d"]);
  });
});

describe("D-214 school labels in the lesson title", () => {
  it("leaves the lesson name out of the Short description when the gate refuses it", () => {
    const title = "Підготовка до Діагностичної роботи №4: відношення, пропорції, масштаб і відсоткове відношення";
    expect(publicLessonName(title)).toBe("");
    const d = shortDescription({ hook: "Чому 1 см на карті — 1 км?", lessonTitle: title, subject: "Математика", grade: 6, lessonVideoId: "abc" });
    expect(d).toContain("Повний урок: https://youtu.be/abc");
    expect(publicTextProblem(d, "description")).toBeNull();
  });
});


describe("D-239 adult course Shorts", () => {
  it("links the full module and the course channel, without the children's family story", async () => {
    const { adultShortDescription } = await import("./youtube-short");
    const d = adultShortDescription({ hook: "Як ChatGPT пише лист за хвилину?", module: "Модуль 3. Переклад і листи", course: "ChatGPT з нуля", moduleVideoId: "xyz", channelUrl: "https://www.youtube.com/@AI-TUTOR-EDU", feedback: "aitutorua@gmail.com" });
    expect(d).toContain("Повний модуль «Модуль 3. Переклад і листи»: https://youtu.be/xyz");
    expect(d).toContain("@AI-TUTOR-EDU");
    expect(d).not.toMatch(/доньк|дітей/u);
    expect(publicTextProblem(d, "description")).toBeNull();
    const en = adultShortDescription({ hook: "Write a letter in a minute", module: "Module 3. Letters", course: "ChatGPT from scratch", channelUrl: "https://www.youtube.com/@AI-TUTOR-EDU", feedback: "aitutorua@gmail.com", en: true });
    expect(en).toContain("Full module «Module 3. Letters» on the channel");
  });
});

it("D-241: sorts Shorts into on the channel, coming and needing attention", async () => {
  const { shortList } = await import("./youtube-short");
  const base = { title: "Звідки 25%? #shorts", at: "2026-12-19T15:00:00Z" };
  const list = shortList([
    { id: "a", lesson: "Модуль 10", adult: true, short: { ...base, state: "ready", youtube: { state: "ready", videoId: "4BgYYNWVMSg" } } },
    { id: "b", lesson: "Модуль 1", adult: true, short: { ...base, state: "planning" } },
    { id: "c", lesson: "Піраміди", adult: false, short: { ...base, state: "ready", youtube: { state: "pending", error: "Чекає своєї черги" } } },
    { id: "d", lesson: "Дроби", adult: false, short: { ...base, state: "error", error: "Не вдалося" } },
    { id: "e", lesson: "Вулкани", adult: false, short: { ...base, state: "skipped" } },
  ]);
  expect(list.onChannel).toMatchObject([{ id: "a", channel: "AI-TUTOR-EDU", title: "Звідки 25%?", videoId: "4BgYYNWVMSg" }]);
  expect(list.coming.map(item => item.id).sort()).toEqual(["b", "c"]);
  expect(list.coming.find(item => item.id === "c")?.status).toBe("Чекає своєї черги");
  expect(list.problems).toMatchObject([{ id: "d", channel: "AI-TUTOR-UA", status: "Не вдалося" }]);
  expect(list.skipped).toBe(1);
});

describe("D-261: course Shorts one a day, and the way to the full module", () => {
  const at = Date.parse("2026-12-28T15:00:00Z");
  const stopped = { state: "ready" as const, slides: [3], hook: "h", title: "t", at: "", youtube: { state: "error" as const, failures: 9, error: "Шортс не викладено. YouTube API 400 uploadLimitExceeded: The user has exceeded" } };

  it("waits 20 hours after the last one and goes up only in the evening", async () => {
    const { adultShortWaitMs, adultShortHour } = await import("./youtube-short");
    expect(adultShortWaitMs(undefined, at)).toBe(0);
    expect(adultShortWaitMs(["2026-12-28T10:00:00Z"], at)).toBe(15 * 3600_000);
    expect(adultShortWaitMs(["2026-12-27T15:05:00Z"], at)).toBe(0);
    expect(adultShortHour("Europe/Kyiv", at)).toBe(true); // 17:00
    expect(adultShortHour("Europe/Kyiv", at - 3600_000)).toBe(false);
    expect(adultShortHour("Europe/Kyiv", at + 5 * 3600_000)).toBe(false); // 22:00
  });

  it("never ends the pause in the daytime or a retry at night: the next evening instead", async () => {
    const { adultShortDelayMs } = await import("./youtube-short");
    expect(adultShortDelayMs(["2026-12-27T15:00:00Z"], "Europe/Kyiv", Date.parse("2026-12-28T11:00:00Z"))).toBe(4 * 3600_000);
    expect(adultShortDelayMs(undefined, "Europe/Kyiv", Date.parse("2026-12-28T23:00:00Z"))).toBe(16 * 3600_000);
    expect(adultShortDelayMs(["2026-12-27T15:05:00Z"], "Europe/Kyiv", at)).toBe(0);
  });

  it("picks Ukrainian Shorts in the course's order, only those the upload limit stopped, and one at a time", async () => {
    const { nextAdultShort } = await import("./youtube-short");
    const row = (id: string, title: string, short: unknown = stopped, language: string | null = null) => ({ id, title, language, short: short as typeof stopped });
    const rows = [row("en1", "Module 1. Start", stopped, "en"), row("m12", "Модуль 12. Листи"), row("m2", "Модуль 2. Запит"),
      row("m1", "Модуль 1. Старт", { ...stopped, youtube: { state: "error", error: "Шортс не викладено. Не вдалося прочитати шортс." } })];
    expect(nextAdultShort(rows)?.id).toBe("m2");
    expect(nextAdultShort([...rows, row("x", "Модуль 9. Х", { ...stopped, youtube: { state: "pending" } })])).toBeNull();
    expect(nextAdultShort([rows[0]!])?.id).toBe("en1");
  });

  it("names the module on the picture, because links under Shorts cannot be pressed", async () => {
    const { moduleCall } = await import("./youtube-short");
    expect(moduleCall("Модуль 5. Кухня, меню і свята")).toEqual({ line: "Повний модуль 5 — на каналі", end: "Повний модуль 5 «Кухня, меню і свята» — на каналі" });
    expect(moduleCall("Модуль 4. Дім і побут: ремонт, прибирання").end).toBe("Повний модуль 4 «Дім і побут» — на каналі");
    expect(moduleCall("Module 3. Letters", true).line).toBe("Full Module 3 on the channel");
    expect(moduleCall("Без номера").line).toBe("Повний модуль — на каналі");
  });
});
