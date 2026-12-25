import { describe, expect, it } from "vitest";
import { captionChunks, captionsSrt, moduleDescription, modulePrompts, moduleTags, withAuthorNote, ADULT_FOOTER, ADULT_FOOTER_EN } from "./course-youtube";
import { publicTextProblem } from "./youtube-public-text";

describe("course module subtitles (D-228)", () => {
  it("cuts narration into sentences that fit two lines", () => {
    const chunks = captionChunks("Привіт! Сьогодні ми навчимося просити штучний інтелект ставити нам уточнювальні запитання, а потім відповідати на них коротко, щоб результат був саме для вас. Готові?");
    expect(chunks[0]).toBe("Привіт!");
    expect(chunks.at(-1)).toBe("Готові?");
    expect(chunks.every(c => c.length <= 85)).toBe(true);
  });

  it("times cues inside each slide and numbers them", () => {
    const srt = captionsSrt([{ narration: "Перше речення. Друге речення.", seconds: 4.35 }, { narration: "Третє.", seconds: 2.35 }], 0.35);
    expect(srt).toContain("1\n00:00:00,000 --> ");
    expect(srt).toContain("3\n00:00:04,350 --> 00:00:06,300\nТретє.");
    expect(srt.split("-->").length - 1).toBe(3);
  });
});

describe("course module description (D-228)", () => {
  const slides = [
    { heading: "Вступ", takeaway: "Запит = роль + задача + контекст + формат." },
    { heading: "Приклад", example: { kind: "text", language: "покращена версія", source: "Склади меню вечерь на 5 днів для сім’ї з 3 людей, без горіхів, до 30 хвилин готування." } },
    { heading: "Квіз", example: { kind: "text", language: "ситуація", source: "Запит: «Сплануй вихідні». А) Нічого. Б) Додасте контекст." } },
    { heading: "Діалог", example: { kind: "text", language: "приклад", source: "Ви: Хочу свято. ШІ: 1) Скільки років? 2) Де?" } },
    { heading: "Коротке", example: { kind: "text", language: "чого бракує?", source: "Поясни дроби." } },
  ];

  it("lists only requests a viewer can copy", () => {
    expect(modulePrompts(slides)).toEqual(["Склади меню вечерь на 5 днів для сім’ї з 3 людей, без горіхів, до 30 хвилин готування."]);
  });

  it("passes the public text gate", () => {
    const text = moduleDescription({ title: "Модуль 2. Як розмовляти з ШІ", course: "ChatGPT для повсякденного життя", slides });
    expect(publicTextProblem(text)).toBeNull();
    expect(text).toContain("Запити з відео");
    expect(moduleTags("Модуль 2. Як розмовляти з ШІ: роль, задача", "ChatGPT для повсякденного життя").join(",").length).toBeLessThanOrEqual(450);
  });
});

describe("English course version on YouTube (D-235)", () => {
  const slides = [
    { heading: "Role", takeaway: "Give the AI a role, a task, context and a format.", example: { kind: "text", language: "template", source: "You are a travel planner. Plan a 3-day trip to Edinburgh for two adults on a budget of 600 USD." } },
    { takeaway: "Check facts that matter.", example: { kind: "text", language: "example", source: "You: hi there, AI: hello how can I help you today with your plans" } },
  ];
  it("writes the description, tags and prompts in English", () => {
    const text = moduleDescription({ title: "Module 2. How to talk to AI", course: "ChatGPT for Everyday Life", slides, en: true });
    expect(text).toContain("a module of the course");
    expect(text).toContain("Plan a 3-day trip to Edinburgh");
    expect(text).not.toMatch(/[А-Яа-яІіЇїЄє]/u);
    expect(text).not.toContain("You: hi there");
    const tags = moduleTags("Module 2. How to talk to AI: role, task", "ChatGPT for Everyday Life", true);
    expect(tags.join(" ")).not.toMatch(/[А-Яа-яІіЇїЄє]|Module 2/u);
    expect(tags).toContain("how to use ChatGPT");
  });
});

describe("author note on @AI-TUTOR-EDU (Alex 2026-12-25)", () => {
  const oldUa = "Канал AI Tutor Edu: короткі практичні курси про штучний інтелект і цифрову безпеку для дорослих, українською. Підписуйтеся, щоб не пропустити наступні модулі.\nКурс підготував тато, а не сертифікований викладач; це не офіційна програма навчання й не матеріал компаній, які створюють ці сервіси.\nУроки для дітей шкільного віку: https://www.youtube.com/@AI-TUTOR-UA";
  const oldEn = "AI Tutor Edu: short practical courses on artificial intelligence and online safety for adults. Subscribe so you don't miss the next modules.\nThis course was made by a dad, not a certified teacher; it is not an official curriculum and not material from the companies behind these services.";
  it("the footers introduce the author by experience, never as a dad", () => {
    for (const f of [ADULT_FOOTER, ADULT_FOOTER_EN]) expect(f).not.toMatch(/тато|\bdad\b/u);
    expect(ADULT_FOOTER).toMatch(/30-річним досвідом/u);
    expect(publicTextProblem(ADULT_FOOTER, "description", [], true)).toBeNull();
    expect(publicTextProblem(ADULT_FOOTER_EN, "description", [], true)).toBeNull();
  });
  it("old video and playlist texts become the new footer, other texts stay", () => {
    expect(withAuthorNote(`Розділи\n\n${oldUa}`)).toBe(`Розділи\n\n${ADULT_FOOTER}`);
    expect(withAuthorNote(oldEn)).toBe(ADULT_FOOTER_EN);
    expect(withAuthorNote("Курс підготував тато, а не сертифікований викладач; це не офіційна програма навчання. Далі")).not.toMatch(/тато/u);
    expect(withAuthorNote("Звичайний опис")).toBe("Звичайний опис");
    expect(withAuthorNote(ADULT_FOOTER)).toBe(ADULT_FOOTER);
  });
});
