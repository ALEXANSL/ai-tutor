import { expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import sharp from "sharp";
import { buildLessonPptx, cleanCredit, deckSizes, TYPE_SCALE } from "./design";
import { cleanDiagram } from "./team";
import { fitSlideText } from "./text-layout";
import { speakerNotes } from "./notes";
import { diagramNumber, type LessonSlidePlan } from "@/lib/lesson-slide-plan";

it("places the stored picture with its credit and never draws decorative shapes", async () => {
  const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#447777" } }).jpeg().toBuffer();
  const slide: LessonSlidePlan["slides"][number] = { heading: "Мінерали", takeaway: "Кристали мають різну форму.", caption: "Грані кристала", photoQuery: "quartz", imagePrompt: "quartz crystal", narration: "Розглянь грані.",
    visual: { kind: "photo", path: "p.jpg", credit: "Quartz · A. Author · CC BY 4.0", sourceUrl: "https://commons.wikimedia.org/wiki/File:Quartz" },
    drawing: [{ shape: "triangle", x: 20, y: 10, width: 40, height: 45, color: "teal" }] };
  const bytes = await buildLessonPptx("Географія", { slides: [slide, { ...slide, heading: "Форма кристала", visual: { kind: "ai", path: "a.jpg", credit: "Ілюстрація створена ШІ" } }, { ...slide, heading: "Без картинки", visual: { kind: "none" } }] }, [jpeg, jpeg, undefined]);
  const parts = unzipSync(bytes);
  const xml = (n: number) => strFromU8(parts[`ppt/slides/slide${n}.xml`]!);
  expect(xml(1)).toContain("<p:pic>"); expect(xml(1)).toContain("CC BY 4.0");
  expect(xml(2)).toContain("<p:pic>"); expect(xml(2)).toContain("Ілюстрація створена ШІ");
  // The last slide has no lesson picture, only the brand character «Вогник» (D-153).
  expect(xml(3).match(/<p:pic>/g)).toHaveLength(1); expect(xml(3)).toContain('descr="Вогник"');
  for (const n of [1, 2, 3]) expect(xml(n)).not.toContain('prst="triangle"');
  expect(speakerNotes(bytes)).toEqual([expect.stringContaining("CC BY 4.0"), "Розглянь грані.", "Розглянь грані."]);
});

it("writes map place names as slide text next to the markers, not inside the picture", async () => {
  const jpeg = await sharp({ create: { width: 120, height: 100, channels: 3, background: "#BFDDE6" } }).jpeg().toBuffer();
  const slide: LessonSlidePlan["slides"][number] = { heading: "Де Греція", takeaway: "Афіни і Крит", caption: "Знайди місця", photoQuery: "", narration: "Карта.",
    visual: { kind: "map", path: "m.jpg", credit: "Карта: Natural Earth", labels: [{ name: "Афіни", x: 0.5, y: 0.4 }, { name: "Крит", x: 0.55, y: 0.42 }] } };
  const xml = strFromU8(unzipSync(await buildLessonPptx("Історія", { slides: [slide] }, [jpeg]))["ppt/slides/slide1.xml"]!);
  expect(xml).toContain("<p:pic>"); expect(xml).toContain(">Афіни<"); expect(xml).toContain(">Крит<");
});

it("draws a diagram slide with real Ukrainian text and numbered steps, no picture (D-147, D-153)", async () => {
  const slide: LessonSlidePlan["slides"][number] = { heading: "Як вставити звук", takeaway: "Чотири кроки", caption: "Кроки по черзі", photoQuery: "", imagePrompt: "", narration: "Крок за кроком.",
    visualType: "diagram", diagram: { layout: "steps", items: [{ title: "Обери слайд", note: "де звук потрібен" }, { title: "Вставлення", note: "вкладка вгорі" }, { title: "Аудіо", note: "вкажи файл" }] }, visual: { kind: "diagram" } };
  const compare = { ...slide, diagram: { layout: "compare" as const, items: [{ title: "Пауза", note: "пам’ятає місце" }, { title: "Стоп", note: "почне спочатку" }] } };
  const parts = unzipSync(await buildLessonPptx("Інформатика", { slides: [slide, compare] }, [undefined, undefined]));
  const steps = strFromU8(parts["ppt/slides/slide1.xml"]!), pair = strFromU8(parts["ppt/slides/slide2.xml"]!);
  expect(steps).not.toContain("<p:pic>");
  for (const text of [">1<", ">2<", ">3<", "Обери слайд", "Вставлення", "Аудіо", "вкажи файл", 'prst="chevron"']) expect(steps).toContain(text);
  for (const text of ["Пауза", "Стоп", "почне спочатку", ">VS<"]) expect(pair).toContain(text);
});

it("fits whole Ukrainian words in narrow text boxes and rejects unfit text", () => {
  const heading = "Мультимедійне обладнання відтворює зображення та звук";
  const fit = fitSlideText(heading, 2.2, 1.4, 30, true);
  expect(fit).not.toBeNull();
  expect(fit!.fontSize).toBeLessThan(30);
  expect(fit!.lines.join(" ")).toBe(heading);
  expect(fit!.lines.length * fit!.lineHeight).toBeLessThanOrEqual(1.4);
  expect(fitSlideText("наддовгеслово".repeat(40), 1, 1, 12, true)).toBeNull();
});

it("exports explicitly placed lines and disables the renderer's automatic wrap", async () => {
  const heading = "Підготовка мультимедійних презентацій для шкільного уроку";
  const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#447777" } }).jpeg().toBuffer();
  const slide: LessonSlidePlan["slides"][number] = { heading, takeaway: "Приклад", caption: "", photoQuery: "", narration: "Текст для голосу." };
  const bytes = await buildLessonPptx("Інформатика", { slides: [slide] }, [jpeg]);
  const xml = strFromU8(unzipSync(bytes)["ppt/slides/slide1.xml"]!);
  const fit = fitSlideText(heading, 5.33, 2.4, TYPE_SCALE.heading, true, true)!;
  expect(fit.lines.length).toBeGreaterThan(1);
  for (const line of fit.lines) expect(xml).toContain(`<a:t>${line}</a:t>`);
  expect(xml).toContain('wrap="none"');
  expect(speakerNotes(bytes)).toEqual([slide.narration]);
});

it("exports slide 48 with the saved compound label in a five-step diagram", async () => {
  const slide: LessonSlidePlan["slides"][number] = {
    heading: "Мультимедіа", takeaway: "Підготуй проєкт", caption: "", photoQuery: "", narration: "Збережене пояснення.",
    visualType: "diagram", diagram: { layout: "steps", items: ["Вступ", "Зображення", "Слайд-тренування", "Озвучення", "Відео"].map(title => ({ title, note: "" })) },
  };
  const plain = { ...slide, diagram: undefined, visualType: "none" as const };
  const bytes = await buildLessonPptx("Інформатика", { slides: [...Array.from({ length: 47 }, () => plain), slide] });
  const xml = strFromU8(unzipSync(bytes)["ppt/slides/slide48.xml"]!);
  expect(xml).toMatch(/Слайд-(?:тренування|<\/a:t>[\s\S]*<a:t>тренування)/u);
  expect(xml).toContain("48 / 48");
  expect(speakerNotes(bytes)[47]).toBe(slide.narration);
});

it("lays out a step diagram as wider rows if a word will not fit in a column", async () => {
  const slide: LessonSlidePlan["slides"][number] = {
    heading: "Мультимедіа", takeaway: "Підготуй проєкт", caption: "", photoQuery: "", narration: "Сценарій.",
    visualType: "diagram", diagram: { layout: "steps", items: ["Вступ", "Зображення", "надзвичайномультимедійний", "Озвучення", "Відео"].map(title => ({ title, note: "Збережена інструкція" })) },
  };
  const bytes = await buildLessonPptx("Інформатика", { slides: [slide] });
  const xml = strFromU8(unzipSync(bytes)["ppt/slides/slide1.xml"]!);
  expect(xml).toContain("надзвичайномультимедійний");
  expect(xml).not.toContain('prst="chevron"');
  expect(xml.match(/>Збережена інструкція</g)).toHaveLength(5);
});

it("varies picture layouts, colours the deck by subject and brings Вогник to the cover and questions (D-153)", async () => {
  const jpeg = await sharp({ create: { width: 160, height: 90, channels: 3, background: "#5588AA" } }).jpeg().toBuffer();
  const picture = (heading: string): LessonSlidePlan["slides"][number] => ({ heading, takeaway: "Коротка думка слайда.", caption: "", photoQuery: "", narration: "Голос.", visual: { kind: "ai", path: "a.jpg", credit: "Ілюстрація створена ШІ" } });
  const slides = [{ ...picture("Давня Греція"), cover: true as const }, ...["Море", "Гори", "Оливи", "Гончар", "Кузня"].map(picture), picture("Чому греки стали мореплавцями?")];
  const { pictureLayout } = await import("./design");
  const layouts: string[] = [];
  slides.slice(1).forEach((s, i) => layouts.push(pictureLayout(s, i, layouts.at(-1) as never)));
  for (let i = 1; i < layouts.length; i++) expect(layouts[i]).not.toBe(layouts[i - 1]);
  expect(new Set(layouts).size).toBeGreaterThanOrEqual(4);
  expect(layouts.at(-1)).toBe("quiz");
  const parts = unzipSync(await buildLessonPptx("Давня Греція", { slides }, slides.map(() => jpeg), { subject: "Історія" }));
  const xml = (n: number) => strFromU8(parts[`ppt/slides/slide${n}.xml`]!);
  expect(xml(1)).toContain('descr="Вогник"'); expect(xml(1)).toContain("C0662E");
  expect(xml(7)).toContain('descr="Вогник"');
  expect(xml(3)).not.toContain('descr="Вогник"');
  for (let n = 2; n <= 7; n++) expect(xml(n)).toContain('typeface="Unbounded"');
});

it("puts the topic's picture beside a diagram when one was drawn (Alex 2026-12-03)", async () => {
  const jpeg = await sharp({ create: { width: 160, height: 90, channels: 3, background: "#5588AA" } }).jpeg().toBuffer();
  const slide: LessonSlidePlan["slides"][number] = { heading: "Олія", takeaway: "Три кроки", caption: "Оливковий гай", photoQuery: "", narration: "Кроки.",
    visualType: "diagram", diagram: { layout: "steps", items: [{ title: "Гай", note: "збирають" }, { title: "Прес", note: "вичавлюють" }, { title: "Порт", note: "везуть" }] }, visual: { kind: "diagram", path: "d.jpg", credit: "Ілюстрація створена ШІ" } };
  const xml = strFromU8(unzipSync(await buildLessonPptx("Історія", { slides: [slide] }, [jpeg]))["ppt/slides/slide1.xml"]!);
  expect(xml).toContain("<p:pic>"); expect(xml).toContain("Гай"); expect(xml).toContain('prst="chevron"');
});

/** The font sizes of every slide text, per slide. */
function sizesOf(bytes: Buffer) {
  const files = unzipSync(bytes);
  return Object.keys(files).filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort((a, b) => parseInt(a.slice(16)) - parseInt(b.slice(16)))
    .map(f => [...strFromU8(files[f]!).matchAll(/<a:rPr lang="en-US" sz="(\d+)"[^>]*>(?:(?!<\/a:rPr>).)*?typeface="(\w+)"/g)].map(m => `${m[2]}:${+m[1]! / 100}`));
}

it("D-155: keeps a text at its size when it fits, and moves words instead of shrinking for a short last line", () => {
  const fit = fitSlideText("Море між островами — це стіна чи дорога?", 6.0, 2.6, 24, true)!;
  expect(fit.fontSize).toBe(24);
  const narrow = fitSlideText("Еллада лежала на півдні Балканського півострова", 5.33, 3.2, 24, true)!;
  expect(narrow.fontSize).toBe(24);
});

it("D-155: one heading size and one text size on every slide of a deck", async () => {
  const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#447777" } }).jpeg().toBuffer();
  const slides: LessonSlidePlan["slides"] = [
    "Через гори чи морем?", "Загадка уроку: море розділяє чи з’єднує?", "Еллада — світ давніх греків", "Пелопоннес", "Чому греки стали мореплавцями", "Що ми дізналися",
  ].map((heading, i) => ({ heading, takeaway: i % 2 ? "Коротка думка." : "Довша думка про те, як гори й море впливали на життя людей у Давній Греції.", caption: "", photoQuery: "", narration: "Текст." }));
  const bytes = await buildLessonPptx("Історія", { slides }, slides.map((_, i) => i === 3 ? undefined : jpeg), { subject: "Історія" });
  const headings = new Set(sizesOf(bytes).flatMap(s => s.filter(x => x.startsWith("Unbounded")))), body = new Set(sizesOf(bytes).flatMap(s => s.filter(x => /^Nunito:(2\d|3\d)$/.test(x))));
  expect([...headings]).toEqual([`Unbounded:${TYPE_SCALE.heading}`]);
  expect([...body]).toEqual([`Nunito:${TYPE_SCALE.body}`]);
});

it("D-155: a deck whose longest heading needs a smaller size uses that size on every slide", () => {
  expect(deckSizes({ heading: 29 }).heading).toBe(29);
  expect(deckSizes({ heading: 12 }).heading).toBe(26);
  expect(deckSizes({}).body).toBe(TYPE_SCALE.body);
});

it("D-176: the title slide lists what the child will learn; the last slide invites to the playlist", async () => {
  const { outroSlide } = await import("@/lib/deck-opening");
  const jpeg = await sharp({ create: { width: 320, height: 180, channels: 3, background: "#C98A4B" } }).jpeg().toBuffer();
  const base: LessonSlidePlan["slides"][number] = { heading: "Цивілізації Стародавнього Сходу", takeaway: "", caption: "", photoQuery: "", narration: "Почнімо!", visual: { kind: "none" } };
  const plan: LessonSlidePlan = { slides: [
    { ...base, cover: true, promise: ["як жили діти в Шумері", "чому Ніл годував Єгипет", "хто придумав клинопис"] },
    { ...base, heading: "Загадка піраміди", takeaway: "Піраміди будували тисячі людей", visual: { kind: "photo", path: "p.jpg", credit: "Pyramids" } },
    { ...base, heading: "Головне", takeaway: "Три річки — три цивілізації" },
    outroSlide(),
  ] };
  const bytes = await buildLessonPptx("Цивілізації", plan, [undefined, jpeg, undefined, undefined], { subject: "Історія" });
  if (process.env.SAVE_PPTX) (await import("node:fs")).writeFileSync(process.env.SAVE_PPTX, bytes);
  const parts = unzipSync(bytes);
  const xml = (n: number) => strFromU8(parts[`ppt/slides/slide${n}.xml`]!);
  expect(xml(1)).toContain("Як жили діти в Шумері"); expect(xml(1)).toContain("Хто придумав клинопис");
  expect(xml(4)).toContain("Що далі?"); expect(xml(4)).toContain("youtube.com/@AI-TUTOR-UA");
  // The conclusion keeps the «last slide» look (Вогник), the outro has its own.
  expect(xml(3)).toContain('descr="Вогник"');
});

it("never stops a deck on its layout: an off-map label is left out and an overlong word is rescued (2026-12-14)", async () => {
  const jpeg = await sharp({ create: { width: 120, height: 100, channels: 3, background: "#BFDDE6" } }).jpeg().toBuffer();
  const map: LessonSlidePlan["slides"][number] = { heading: "Океан — фабрика пари", takeaway: "Найбільше пари дає Світовий океан", caption: "Океани", photoQuery: "", narration: "Карта.",
    visual: { kind: "map", path: "m.jpg", credit: "Карта: Natural Earth", labels: [{ name: "Тихий океан", x: -4.43, y: 0.39 }, { name: "Індійський океан", x: 0.97, y: 0.8 }] } };
  const word = { ...map, heading: "Н".repeat(400), visual: { kind: "none" as const } };
  const parts = unzipSync(await buildLessonPptx("Природознавство", { slides: [map, word] }, [jpeg, undefined]));
  const first = strFromU8(parts["ppt/slides/slide1.xml"]!);
  expect(first).not.toContain("Тихий океан"); expect(first).toContain(">Індійський океан<");
  for (const [, x] of first.matchAll(/<a:off x="(-?\d+)"/g)) expect(Number(x)).toBeGreaterThanOrEqual(0);
  expect(strFromU8(parts["ppt/slides/slide2.xml"]!)).toContain("…");
});

it("D-195: draws a code example as real text with the page the browser shows beside it", async () => {
  const slide: LessonSlidePlan["slides"][number] = { heading: "Скелет сторінки", takeaway: "head і body", caption: "", photoQuery: "", imagePrompt: "", narration: "Подивись на код.", visual: { kind: "example" },
    example: { kind: "code", language: "html", showResult: true, result: "", highlight: ["<title>"], source: "<html>\n  <head><title>Мій сайт</title></head>\n  <body><h1>Привіт</h1></body>\n</html>" } };
  const sentence: LessonSlidePlan["slides"][number] = { ...slide, heading: "Підмет", example: { kind: "text", language: "Приклад", showResult: false, result: "Хто? Шпаки.", highlight: ["шпаки"], source: "Прилетіли шпаки." } };
  const parts = unzipSync(await buildLessonPptx("Інформатика", { slides: [slide, sentence] }, [undefined, undefined]));
  const code = strFromU8(parts["ppt/slides/slide1.xml"]!), text = strFromU8(parts["ppt/slides/slide2.xml"]!);
  expect(code).not.toContain("<p:pic>");
  for (const part of ["Roboto Mono", "&lt;title&gt;", "Мій сайт", "Привіт", "index.html"]) expect(code).toContain(part);
  for (const part of ["Прилетіли ", ">шпаки<", "Хто? Шпаки."]) expect(text).toContain(part);
});

it("D-203: an adult course module has no Вогник, a «Модуль курсу» chip, the adult channel and whole screenshots", async () => {
  const jpeg = await sharp({ create: { width: 160, height: 90, channels: 3, background: "#5588AA" } }).jpeg().toBuffer();
  const tall = await sharp({ create: { width: 90, height: 160, channels: 3, background: "#EEEEEE" } }).png().toBuffer();
  const picture = (heading: string): LessonSlidePlan["slides"][number] => ({ heading, takeaway: "Коротка думка слайда.", caption: "", photoQuery: "", narration: "Голос.", visual: { kind: "ai", path: "a.jpg", credit: "Ілюстрація створена ШІ" } });
  const { outroSlide } = await import("@/lib/deck-opening");
  const { pictureLayout } = await import("./design");
  const screen: LessonSlidePlan["slides"][number] = { ...picture("Фейковий магазин"), photoQuery: "own:own-1", visual: { kind: "screen", path: "course-media/x.png", credit: "Скріншот автора курсу" } };
  expect(pictureLayout(screen, 0)).toBe("map");
  const slides = [{ ...picture("Безпечні покупки"), cover: true as const }, picture("Що перевірити?"), screen, picture("Висновок"), outroSlide({ audience: "adult" })];
  const parts = unzipSync(await buildLessonPptx("Безпечні покупки", { slides }, [jpeg, jpeg, tall, jpeg, undefined], { subject: "Безпечні покупки", course: { audience: "adult", module: true } }));
  const xml = (n: number) => strFromU8(parts[`ppt/slides/slide${n}.xml`]!);
  for (let n = 1; n <= 5; n++) expect(xml(n)).not.toContain('descr="Вогник"');
  expect(xml(1)).toContain("Модуль курсу");
  expect(xml(3)).toContain("Скріншот автора курсу");
  expect(xml(5)).toContain("@AI-TUTOR-EDU"); expect(xml(5)).not.toContain("До зустрічі!");
});

it("D-223: answer options are readable cards with letters even with an answer line below", async () => {
  const slide = { heading: "Що зробите?", takeaway: "", caption: "", photoQuery: "", imagePrompt: "", narration: "x", visual: { kind: "none" }, visualType: "example",
    example: { kind: "text", result: "Правильно Б. А повторює помилку адвокатів, В — не перевірка.", source: "ChatGPT дав цитату з посиланням. А) Вставлю як є. Б) Відкрию посилання й знайду цитату. В) Попрошу ШІ підтвердити.", language: "ситуація", highlight: ["Б) Відкрию посилання й знайду цитату."], showResult: false } } as unknown as LessonSlidePlan["slides"][number];
  const xml = strFromU8(unzipSync(await buildLessonPptx("Курс", { slides: [slide] }, [undefined]))["ppt/slides/slide1.xml"]!);
  for (const letter of ["А", "Б", "В"]) expect(xml).toContain(`>${letter}<`);
  // The highlight quotes the option with its letter; the option is still marked (bold).
  expect(xml).toMatch(/b="1"[^>]*>(?:<[^>]+>)*Відкрию посилання/);
  const sizes = [...xml.matchAll(/sz="(\d+)"[^>]*b="1"[^>]*>(?:<[^>]+>)*[АБВ]</g)].map(m => Number(m[1]) / 100);
  expect(sizes).toHaveLength(3);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11);
});

it("draws a chart and a time line to scale from the numbers (D-265)", async () => {
  expect(["54 мм", "−3 °C", "356 р. до н. е.", "1 204,5 км", "немає"].map(diagramNumber)).toEqual([54, -3, -356, 1204.5, undefined]);
  expect(cleanDiagram({ layout: "bars", items: [{ title: "Січень", note: "багато" }, { title: "Липень", note: "70 мм" }] }).layout).toBe("cards");
  expect(cleanDiagram({ layout: "compare", items: ["а", "б", "в"].map(title => ({ title, note: "" })) })).toMatchObject({ layout: "cards", items: [{}, {}, {}] });
  const months = ["Січ", "Лют", "Бер", "Кві", "Тра", "Чер", "Лип", "Сер", "Вер", "Жов", "Лис", "Гру"], rain = [40, 36, 39, 48, 55, 80, 70, 60, 52, 38, 45, 46];
  const base: LessonSlidePlan["slides"][number] = { heading: "Опади в Києві за місяцями", takeaway: "Найбільше опадів улітку", caption: "", photoQuery: "", imagePrompt: "", narration: "Поглянь.", visualType: "diagram", visual: { kind: "diagram" } };
  const slides = [
    { ...base, diagram: { layout: "bars" as const, items: months.map((title, i) => ({ title, note: `${rain[i]} мм` })) } },
    { ...base, heading: "Температура за місяцями", diagram: { layout: "bars" as const, items: [["Січень", "−5 °C"], ["Квітень", "9 °C"], ["Липень", "20 °C"], ["Жовтень", "8 °C"]].map(([title, note]) => ({ title: title!, note: note! })) } },
    { ...base, heading: "Життя Александра", diagram: { layout: "scale" as const, items: [["Народився", "356 р. до н. е."], ["Став царем", "336 р. до н. е."], ["Граник", "334 р. до н. е."], ["Ісс", "333 р. до н. е."], ["Гавгамели", "331 р. до н. е."], ["Помер у Вавилоні", "323 р. до н. е."]].map(([title, note]) => ({ title: title!, note: note! })) } },
  ];
  const bytes = await buildLessonPptx("Географія", { slides }, [undefined, undefined, undefined]);
  if (process.env.DECK_OUT) (await import("node:fs")).writeFileSync(process.env.DECK_OUT, bytes);
  const xml = strFromU8(unzipSync(bytes)["ppt/slides/slide1.xml"]!);
  const heights = [...xml.matchAll(/cy="(\d+)"\/><\/a:xfrm><a:prstGeom prst="rect"><a:avLst><\/a:avLst><\/a:prstGeom><a:solidFill><a:srgbClr val="2EC4B6/gu)].map(m => Number(m[1]));
  expect(heights).toHaveLength(12);
  expect(heights[5]! / heights[0]!).toBeCloseTo(2, 1);
});

it("shows the author of a photo without Commons service notes", () => {
  expect(cleanCredit("No machine-readable author provided. Matijap assumed (based on copyright claims).")).toBe("Matijap");
  expect(cleanCredit("Magrippa at English Wikipedia")).toBe("Magrippa at English Wikipedia");
});

it("D-265: the source of a photo is one readable line, keeps the licence and says a doubled name once", async () => {
  const jpeg = await sharp({ create: { width: 160, height: 90, channels: 3, background: "#5588AA" } }).jpeg().toBuffer();
  const credit = "The Death of Alexander the Great after a very long painting title that never ends and goes on and on and on for ever · Unknown authorUnknown author · CC BY-SA 4.0";
  const s: LessonSlidePlan["slides"][number] = { heading: "Вавилон", takeaway: "Коротка думка слайда.", caption: "", photoQuery: "", narration: "Голос.", visual: { kind: "photo", path: "a.jpg", credit, sourceUrl: "https://example.org/a" } };
  const parts = unzipSync(await buildLessonPptx("Історія", { slides: [s, s, s] }, [jpeg, jpeg, jpeg]));
  for (const n of [1, 2, 3]) expect(strFromU8(parts[`ppt/slides/slide${n}.xml`]!)).toMatch(/sz="1000"[^]*?<a:t>Фото · The Death[^<]*… · Unknown author · CC BY-SA 4\.0</);
});
