import { describe, expect, it } from "vitest";
import { isThinAutoDescription, richDescription, matchLesson, matchPlaylist, playlistGrade, playlistKey, playlistTitle, prettySubject, videoDescription, videoTags, videoTitle } from "./youtube-metadata";

describe("youtube metadata (ADR-054)", () => {
  const channel = [
    { id: "geo", title: "ГЕОГРАФІЯ" },
    { id: "hist", title: "ІСТОРІЯ" },
    { id: "lit", title: "УКРАЇНСЬКА ЛІТЕРАТУРА 6 КЛАС НУШ" },
  ];

  it("reuses the parent's own playlists whatever the case or grade suffix", () => {
    expect(matchPlaylist("Географія", 6, channel)?.id).toBe("geo");
    expect(matchPlaylist("Історія", 6, channel)?.id).toBe("hist");
    expect(matchPlaylist("Українська література", 6, channel)?.id).toBe("lit");
    expect(matchPlaylist("Математика", 6, channel)).toBeUndefined();
  });

  it("never puts a 7th-grade lesson into the 6th-grade playlist", () => {
    const graded = [{ id: "h6", title: "Історія · 6 клас" }];
    expect(matchPlaylist("Історія", 7, graded)).toBeUndefined();
    expect(matchPlaylist("Історія", 6, [...graded, { id: "old", title: "ІСТОРІЯ" }])?.id).toBe("h6");
  });

  it("names playlists in one house format", () => {
    expect(playlistTitle("ІСТОРІЯ", 6)).toBe("Історія · 6 клас");
    expect(playlistTitle("Українська література", 7)).toBe("Українська література · 7 клас");
    expect(playlistGrade("УКРАЇНСЬКА ЛІТЕРАТУРА 6 КЛАС НУШ")).toBe(6);
    expect(playlistGrade("Історія · 7 клас")).toBe(7);
    expect(playlistGrade("ІСТОРІЯ")).toBeUndefined();
    expect(playlistKey("Історія · 6 клас")).toBe(playlistKey("ІСТОРІЯ"));
    expect(prettySubject("Українська література")).toBe("Українська література");
    expect(playlistTitle("ІСТОРІЯ", null)).toBe("Історія");
    expect(matchPlaylist("Історія", null, [{ id: "h6", title: "Історія · 6 клас" }])?.id).toBe("h6");
  });

  it("writes a description from the lesson plan within YouTube's limits", () => {
    const text = videoDescription({ title: "Держави Стародавнього Сходу", subject: "ІСТОРІЯ", grade: 6, headings: ["Держави Стародавнього Сходу", "Єгипет", "Месопотамія"], takeaways: ["Перші держави виникли біля річок."] });
    expect(text).toContain("урок з предмета «Історія», 6 клас");
    expect(text).toContain("1. Єгипет");
    expect(text).toContain("• Перші держави виникли біля річок.");
    expect(text).not.toContain("1. Держави Стародавнього Сходу");
    const long = videoDescription({ title: "T", subject: null, headings: Array.from({ length: 400 }, (_, i) => `Дуже довгий заголовок слайда номер ${i}`), takeaways: [] });
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(5000);
  });

  it("keeps titles and tags valid", () => {
    expect(videoTitle("<b>Урок</b>")).toBe("bУрок/b");
    expect(videoTitle("а".repeat(150)).length).toBe(100);
    expect(videoTags("Еволюція", "Історія", 6)).toEqual(["Історія", "6 клас", "історія 6 клас", "історія 6 клас відеоурок", "історія для дітей", "історія українською", "відеоурок", "дистанційне навчання", "українська школа за кордоном", "Еволюція", "урок", "українською"]);
  });

  it("finds the lesson of a hand-uploaded video despite case and extra words", () => {
    const lessons = [{ title: "Держави Стародавнього Сходу" }, { title: "Родина, дитинство й освіта на Стародавньому Сході" }, { title: "Форми рельєфу" }];
    expect(matchLesson("ДЕРЖАВИ СТАРОДАВНЬОГО СХОДУ", lessons)?.title).toBe("Держави Стародавнього Сходу");
    expect(matchLesson("Родина дитинство і освіта на Стародавньому Сході", lessons)?.title).toBe("Родина, дитинство й освіта на Стародавньому Сході");
    expect(matchLesson("Форми рельєфу України", lessons)?.title).toBe("Форми рельєфу");
    expect(matchLesson("Янгол Охоронець", lessons)).toBeUndefined();
  });

  it("replaces only its own descriptions written without the lesson plan", () => {
    expect(isThinAutoDescription(videoDescription({ title: "Еволюція", subject: "Історія", headings: [], takeaways: [] }))).toBe(true);
    expect(isThinAutoDescription(videoDescription({ title: "Еволюція", subject: "Історія", headings: ["Еволюція", "Дарвін"], takeaways: [] }))).toBe(false);
    expect(isThinAutoDescription("Опис, який написав тато")).toBe(false);
  });
});

describe("richDescription (D-151)", () => {
  const written = {
    hook: "Як люди навчилися вирощувати хліб біля великих річок?",
    learn: ["Чому перші держави виникли в долинах Нілу, Тигру і Євфрату", "Що таке зрошувальне землеробство"],
    terms: [{ term: "Цивілізація", meaning: "високий рівень розвитку суспільства" }],
    forAdults: "Для 6 класу, тема «Стародавній Схід»: зручно для повторення.",
    hashtags: ["історія", "6 клас", "#НУШ"],
    tags: [],
  };
  it("has the sections a parent looks for and is no longer thin", () => {
    const text = richDescription({ title: "Цивілізації річкових долин", subject: "ІСТОРІЯ", grade: 6 }, written);
    expect(text).toContain("урок з предмета «Історія», 6 клас.");
    expect(text).toContain("Що ви дізнаєтесь:\n• Чому перші держави");
    expect(text).toContain("Ключові поняття:\n• Цивілізація — високий рівень розвитку суспільства");
    expect(text).toContain("#історія #6клас #НУШ");
    expect(isThinAutoDescription(text)).toBe(false);
  });
});

describe("one lesson, one video (2026-12-04)", () => {
  it("gives file-style titles spaces", async () => {
    const { videoTitle, titleKey } = await import("./youtube-metadata");
    expect(videoTitle("Урок_17_Хмарна_Безпека")).toBe("Хмарна Безпека");
    expect(videoTitle("Урок 19. Від слайда до короткого відео")).toBe("Від слайда до короткого відео");
    expect(videoTitle("Урок 1. Безпека і мультимедіа")).toBe("Безпека і мультимедіа");
    expect(videoTitle("Урок 5")).toBe("Урок 5");
    // Alex 2026-12-15: the number goes wherever it stands.
    expect(videoTitle("Хмарна безпека. Урок 1")).toBe("Хмарна безпека");
    expect(videoTitle("HTML (урок 2): теги")).toBe("HTML: теги");
    expect(videoTitle("Урок 1, частина 2: HTML")).toBe("Частина 2: HTML");
    expect(videoTitle("Розширений урок про теги")).toBe("Розширений урок про теги");
    expect(videoTitle("§ 17. Життя в річкових долинах")).toBe("Життя в річкових долинах");
    expect(videoTitle("§17 життя в річкових долинах")).toBe("Життя в річкових долинах");
    expect(videoTitle("Давня Греція (§ 20–21)")).toBe("Давня Греція");
    expect(videoTitle("Параграф 5. Рельєф України")).toBe("Рельєф України");
    expect(videoTitle("Урок 3. § 12. Вітер")).toBe("Вітер");
    expect(titleKey("Урок_17_Хмарна_Безпека")).toBe(titleKey("урок 17. Хмарна безпека"));
  });

  it("keeps the newest public copy of a doubled lesson and retires the rest", async () => {
    const { duplicateUploads } = await import("./youtube-metadata");
    const v = (id: string, title: string, at: string, privacyStatus = "public") => ({ id, snippet: { title, publishedAt: at }, status: { privacyStatus } });
    const groups = duplicateUploads([
      v("a", "Урок 1. Безпека і мультимедіа", "2026-12-04T03:50:00Z"),
      v("b", "Урок 1. Безпека і мультимедіа", "2026-12-04T04:02:00Z"),
      v("c", "Урок 1. Безпека і мультимедіа", "2026-12-01T00:00:00Z", "private"),
      v("d", "Інший урок", "2026-12-04T04:00:00Z"),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.keep.id).toBe("b");
    expect(groups[0]!.retire.map(r => r.id)).toEqual(["a"]);
  });
});

describe("search titles (2026-12-04)", () => {
  it("adds the subject and grade people search for, and keeps duplicates detectable", async () => {
    const { searchTitle, titleKey } = await import("./youtube-metadata");
    expect(searchTitle("Урок 1. Безпека і мультимедіа", "ІНФОРМАТИКА", 6)).toBe("Безпека і мультимедіа | Інформатика 6 клас");
    expect(searchTitle("Безпека і мультимедіа | Інформатика 6 клас", "Інформатика", 6)).toBe("Безпека і мультимедіа | Інформатика 6 клас");
    expect(titleKey("Безпека і мультимедіа | Інформатика 6 клас")).toBe(titleKey("Безпека і мультимедіа"));
    expect(searchTitle("а".repeat(95), "Історія", 6)).toBe("а".repeat(95));
  });

  it("refuses written titles with school-specific numbering", async () => {
    const { cleanWrittenTitle } = await import("./youtube-metadata");
    expect(cleanWrittenTitle("Підготовка до діагностичної роботи №4")).toBe("");
    expect(cleanWrittenTitle("«Відношення, пропорції й масштаб: як не помилитися»")).toBe("Відношення, пропорції й масштаб: як не помилитися");
    expect(cleanWrittenTitle("Урок 3. Вітер")).toBe("");
  });
});

describe("no official-curriculum claim (Alex 2026-12-04)", () => {
  it("descriptions carry the family story and the not-official note, never 'за програмою НУШ'", async () => {
    const { richDescription, videoDescription, playlistDescription, NOT_OFFICIAL } = await import("./youtube-metadata");
    const texts = [
      richDescription({ title: "Вітер", subject: "Географія", grade: 6 }, { hook: "h", learn: ["a"], terms: [], forAdults: "f", hashtags: ["вітер"], tags: [] }),
      videoDescription({ title: "Вітер", subject: "Географія", grade: 6, headings: [], takeaways: [] }),
      playlistDescription("Географія", 6),
    ];
    for (const t of texts) {
      expect(t).toContain(NOT_OFFICIAL);
      expect(t).not.toContain("НУШ");
    }
  });
});

describe("paragraph numbers (Alex 2026-12-05)", () => {
  it("never reach titles or descriptions", async () => {
    const { withoutParagraphNumbers, cleanWrittenTitle } = await import("./youtube-metadata");
    expect(withoutParagraphNumbers("Повторіть § 17 і § 18.\nДругий рядок (параграф 4)")).toBe("Повторіть і.\nДругий рядок");
    expect(withoutParagraphNumbers("Ціна 17 гривень")).toBe("Ціна 17 гривень");
    expect(cleanWrittenTitle("§ 17. Життя в річкових долинах")).toBe("Життя в річкових долинах");
  });
});

describe("withChannelFooter (Alex 2026-12-08)", () => {
  it("adds the subscribe reminder and the feedback mailbox once", async () => {
    const { withChannelFooter, FEEDBACK_EMAIL } = await import("./youtube-metadata");
    const once = withChannelFooter("Урок про вітер.");
    expect(once).toContain("Підписуйтеся на канал");
    expect(once).toContain(FEEDBACK_EMAIL);
    expect(withChannelFooter(once)).toBe(once);
  });
  it("keeps a long description within YouTube's limit", async () => {
    const { withChannelFooter, FEEDBACK_EMAIL } = await import("./youtube-metadata");
    const long = Array.from({ length: 200 }, (_, i) => `Рядок опису номер ${i} про цікавий урок.`).join("\n");
    const out = withChannelFooter(long);
    expect(new TextEncoder().encode(out).length).toBeLessThanOrEqual(4800);
    expect(out.endsWith(`пишіть на ${FEEDBACK_EMAIL}`)).toBe(true);
  });
});

describe("look-alike titles (Alex 2026-12-08)", () => {
  it("finds near-identical titles and leaves different topics alone", async () => {
    const { similarTitles } = await import("./youtube-metadata");
    expect(similarTitles("Як утворюється вітер, бризи, мусони і роза вітрів | Географія 6 клас", "Як утворюється вітер: тиск, бризи, мусони і роза вітрів | Географія 6 клас")).toBe(true);
    expect(similarTitles("Олександр Гаврош: Різдвяна історія ослика Хвостика", "Олександр Гаврош: образ Хвостика, мрія і художні деталі")).toBe(false);
    expect(similarTitles("Коло і довжина кола: радіус, діаметр, π і оберти", "Коло, круг, площа круга, сектор і кільце: задачі")).toBe(false);
  });
  it("calls two lessons the same only when most slide headings match", async () => {
    const { sameLessonContent } = await import("./youtube-metadata");
    const a = ["Вітер", "Атмосферний тиск", "Бризи", "Мусони", "Роза вітрів"];
    expect(sameLessonContent(a, ["Вітер", "Атмосферний тиск", "Бризи вдень і вночі", "Мусони", "Роза вітрів", "Підсумок"])).toBe(true);
    expect(sameLessonContent(a, ["Вітер", "Як виміряти швидкість", "Шкала Бофорта", "Ураган", "Підсумок"])).toBe(false);
  });
});

describe("searchTitle (Alex 2026-12-15)", () => {
  it("never names the subject twice", async () => {
    const { searchTitle } = await import("./youtube-metadata");
    expect(searchTitle("Моя перша вебсторінка HTML — інформатика, 6 клас", "ІНФОРМАТИКА", 6)).toBe("Моя перша вебсторінка HTML | Інформатика 6 клас");
    expect(searchTitle("Хмарна безпека. Урок 1 | Інформатика 6 клас", "ІНФОРМАТИКА", 6)).toBe("Хмарна безпека | Інформатика 6 клас");
  });
});
