import { solutionFixes } from "./math/solution-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { z } from "zod";
import type { DeckReview } from "@/lib/deck-team";

const f = vi.hoisted(() => ({ call: vi.fn(), update: vi.fn(), material: vi.fn(), route: vi.fn(), upsert: vi.fn(), settings: vi.fn(), research: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/router", () => ({ callStructured: f.call, defaultRouterDeps: { providers: { structured: {} } } }));
vi.mock("./store", () => ({ updateDeck: f.update }));
vi.mock("./lesson-content", () => ({ lessonSlideSource: f.material }));
vi.mock("@/server/studio/gemini", () => ({ geminiStudio: vi.fn() }));
vi.mock("@/server/quality/rules", () => ({ qualitySettings: f.settings, ownerRules: async () => "Правила Алекса: тест" }));
vi.mock("@/server/quality/research", () => ({ researchBrief: f.research }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ from: () => ({ upsert: f.upsert }) }) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => ({ eq: () => ({ maybeSingle: f.route }) }) }) }));
import { runDeckTeamStep, deckTeamSystem, cleanDiagram, cleanNarration, DECK_TEAM_ROUTES, ukrainianTextFixes, editorPart, authorMaterialNote, callDeckTeam, DeckRoleConflictError } from "./team";
import { ProviderError, type PromptContent } from "@/server/ai/types";
import { seededRoute } from "@/server/ai/seeded-route";

/** The whole question a role was asked, whether it was sent as one text or as cached + changing parts. */
const asked = (prompt: PromptContent) => typeof prompt === "string" ? JSON.parse(prompt) : Object.assign({}, ...prompt.map(b => JSON.parse(b.text)));
let deck: NarratedDeck;
/** A deck begun before D-267 still has its own review and editor. */
let reviewed = false;
const step = () => runDeckTeamStep("family", "deck", deck, deck.generated!);
const route = (role: string) => {
  const plan = DECK_TEAM_ROUTES[role.replace("deck.", "") as keyof typeof DECK_TEAM_ROUTES];
  return { role, primary_provider: plan.primary.provider, primary_model: plan.primary.model, fallback_provider: plan.fallback.provider, fallback_model: plan.fallback.model, params: {} };
};
const noExample = { kind: "none", language: "", source: "", highlight: [], showResult: false, result: "" };
const words = { heading: "Олімп", takeaway: "Боги жили на Олімпі", screen: "Карта з горою Олімп", example: noExample, narration: "Уяви гору до неба…" };
const noQuiz = { options: [], correct: 0, reveal: false };
const noDiagram = { layout: "cards", items: [] };
const visual = { visualType: "map", places: [{ name: "Олімп", lat: 40.08, lon: 22.36 }], map: { route: false, areas: [] }, sketch: { svg: "", labels: [] }, photoQuery: "", imagePrompt: " ", diagram: noDiagram, caption: "Знайди Олімп." };
/** D-267: the author writes the words and orders the picture in one answer. */
const slide = { ...words, ...visual, quiz: noQuiz, mustShow: [] as string[] };
const written = { heading: slide.heading, takeaway: slide.takeaway, narration: slide.narration };
const review = (patch: Partial<DeckReview> = {}): DeckReview => ({ verdict: "ok", scores: { facts: 5, coverage: 5, age: 5, pedagogy: 4, voice: 5, visuals: 4 }, summary: "Добре.", fixes: [], ...patch });
const answers: Record<string, unknown> = {
  "deck.analyst": { subject: "Історія", topic: "Міфи", textbookGoals: [], keyFacts: [{ fact: "Олімп — гора", evidence: "гора Олімп" }], terms: [], people: [], places: [], dates: [], quotes: [], doubts: [], readings: [] },
  "deck.council": { goals: { know: [], understand: [], able: [] }, bigIdeas: ["Боги"], misconceptions: [], hook: "Загадка", promise: ["хто жив на Олімпі"], associations: [], emotionalArc: "", ageNotes: "", expertNotes: "", slidePlan: [{ purpose: "гачок", idea: "Олімп", image: "Mount Olympus", mustShow: ["гора"] }], checkQuestions: [] },
  "deck.teacher": { slides: [slide] },
  "deck.art": { visuals: [visual] },
};

beforeEach(() => {
  vi.resetAllMocks();
  reviewed = false;
  deck = { driveId: "", subjectId: "s", state: "processing", title: "Міфи Греції", revision: 0, slides: [], error: "", published: false, generated: { href: "/l/1", wishes: "" } };
  f.material.mockResolvedValue("Текст уроку про Олімп");
  f.settings.mockResolvedValue({ research: false, recheck: false, rules: "" });
  f.upsert.mockResolvedValue({ error: null });
  let current = "";
  f.route.mockImplementation(async () => ({ data: route(current), error: null }));
  f.call.mockImplementation(async (role: string, _req, _ctx, deps) => {
    const r = await deps.loadRoute();
    return { result: answers[role], model: { provider: r.primary_provider, model: r.primary_model } };
  });
  f.upsert.mockImplementation(async (row: { role?: string }) => { if (row.role) current = row.role; return { error: null }; });
  f.update.mockImplementation(async (_f, _id, prev, patch) => { deck = { ...prev, ...patch, revision: prev.revision + 1 }; if (reviewed && deck.generated?.team) deck.generated.team.single = undefined; return deck; });
});

describe("research and the second review round (D-175)", () => {
  const research = { summary: "Як зрозуміли", audience: "6 клас", format: "15 хв", must: ["Олімп"], nice: [], later: [], methods: [{ name: "Карта", apply: "показати", source: "" }],
    facts: [{ fact: "Олімп — 2917 м", sources: ["https://en.wikipedia.org/wiki/Mount_Olympus"] }], corrections: [], doubtful: ["точна дата"], sources: [], model: "openai/gpt-5.4", web: true, costUsd: 0.2, at: "" };
  beforeEach(() => { reviewed = true; });
  it("researches online, gives the brief to the council and reviews again after the editor", async () => {
    f.settings.mockResolvedValue({ research: true, recheck: true, rules: "" });
    f.research.mockResolvedValue(research);
    const reviews = [review({ verdict: "revise", fixes: [{ slide: 1, problem: "Немає питання", fix: "Додай питання" }] }), review()];
    answers["deck.editor"] = { slides: [{ ...slide, ...visual, narration: "А як думаєш?" }] };
    f.call.mockImplementation(async (role: string, _req, _ctx, deps) => {
      const r = await deps.loadRoute();
      return { result: role === "deck.review" ? reviews.shift() : answers[role], model: { provider: r.primary_provider, model: r.primary_model } };
    });
    for (let i = 0; i < 6; i++) await step();
    expect(deck.generated?.plan).toBeUndefined();
    await step();
    expect(f.call.mock.calls.map(c => c[0])).toEqual(["deck.analyst", "deck.council", "deck.teacher", "deck.review", "deck.editor", "deck.review"]);
    expect(f.research).toHaveBeenCalledOnce();
    expect(asked(f.call.mock.calls[1]![1].prompt).research.must).toEqual(["Олімп"]);
    expect(f.call.mock.calls[1]![1].system).toContain("Правила Алекса: тест");
    // The reviewer may search the web; the second round sees the editor's slides and the earlier fixes.
    expect((await f.call.mock.calls[3]![3].loadRoute()).params.web_search).toEqual({ max_calls: 5 });
    const second = asked(f.call.mock.calls[5]![1].prompt);
    expect(second.round).toBe(2);
    expect(second.slides[0].narration).toBe("А як думаєш?");
    expect(deck.generated?.team?.rounds?.map(r => r.round)).toEqual([1, 2]);
    expect(deck.generated?.plan?.slides[1]).toMatchObject({ narration: "А як думаєш?" });
  });

  it("goes on without research when it fails (no hard stop)", async () => {
    f.settings.mockResolvedValue({ research: true, recheck: false, rules: "" });
    f.research.mockRejectedValue(new Error("network"));
    answers["deck.review"] = review();
    for (let i = 0; i < 5; i++) await step();
    expect(deck.generated?.team?.research).toEqual({ skipped: "error" });
    expect(deck.generated?.plan).toBeDefined();
  });
});

describe("lesson team (ADR-052)", () => {
  it("writes the lesson in three saved steps: facts, plan, and words with their pictures together (D-267)", async () => {
    for (let i = 0; i < 3; i++) await expect(step()).resolves.toEqual({ requeue: true });
    expect(f.call.mock.calls.map(c => c[0])).toEqual(["deck.analyst", "deck.council", "deck.teacher"]);
    expect(deck.generated?.team?.models).toEqual({ analyst: "gemini/gemini-3.1-flash-lite", council: "anthropic/claude-opus-5-5", teacher: "anthropic/claude-opus-5-5" });
    expect(deck.generated?.plan?.slides).toEqual([
      // D-176: the title slide promises what the child will learn; the last slide leads to the playlist.
      expect.objectContaining({ cover: true, heading: deck.title, visual: { kind: "none" }, promise: ["хто жив на Олімпі"], narration: expect.stringContaining("ти дізнаєшся: хто жив на Олімпі") }),
      { ...written, ...visual, imagePrompt: "", map: undefined, sketch: undefined },
      expect.objectContaining({ outro: true, heading: "Що далі?" }),
    ]);
    // One reading, by the release reviewer, before any picture or voice is paid for.
    expect(deck.gate).toMatchObject({ status: "check", round: 0 });
  });

  it("gives a part with plain mistakes back to its author once, only the wrong slides (D-267)", async () => {
    const plan = [1, 2, 3].map(n => ({ purpose: "пояснення", idea: `Думка ${n}`, image: "x", mustShow: [] }));
    const council = answers["deck.council"];
    answers["deck.council"] = { ...(council as object), slidePlan: plan };
    const question = { ...slide, visualType: "none", places: [], heading: "Хто бог моря?", narration: "Подумай…", quiz: { options: ["Зевс", "Посейдон"], correct: 2, reveal: false } };
    const answer = { ...question, heading: "Відповідь", narration: "Правильна відповідь — А, Посейдон.", quiz: { options: ["Посейдон", "Зевс"], correct: 1, reveal: true } };
    const turns = [[{ ...slide, visualType: "illustration", places: [], imagePrompt: "a sea god", mustShow: ["бог моря з тризубом"], narration: "Подивись на карту: ось море." }, question, answer], [{ ...slide, narration: "Подивись на карту: ось море." }]];
    f.call.mockImplementation(async (role: string, _req, _ctx, deps) => { const r = await deps.loadRoute(); return { result: role === "deck.teacher" ? { slides: turns.shift() } : answers[role], model: { provider: r.primary_provider, model: r.primary_model } }; });
    for (let i = 0; i < 4; i++) await step();
    answers["deck.council"] = council;
    const second = asked(f.call.mock.calls[3]![1].prompt).correct;
    expect(second).toMatchObject({ slideNumbers: [1], remarks: [{ slide: 1, problem: expect.stringContaining("карти на слайді немає") }] });
    const slides = deck.generated!.plan!.slides;
    expect(slides[1]).toMatchObject({ visualType: "map" });
    // The answer slide takes the order of the question, and the voice the right letter.
    expect(slides[3]).toMatchObject({ quiz: { options: ["Зевс", "Посейдон"], correct: 2, reveal: true }, narration: "Правильна відповідь — Б, Посейдон." });
    expect(f.call).toHaveBeenCalledTimes(4);
  });

  it("adds slides for terms the plan forgot, once, and goes on when that fails (D-268)", async () => {
    const analyst = answers["deck.analyst"];
    answers["deck.analyst"] = { ...(analyst as object), terms: [{ term: "Гідросфера", meaning: "водна оболонка" }] };
    const extra = { after: 1, purpose: "пояснення", idea: "Гідросфера — водна оболонка Землі", image: "схема", mustShow: ["океан"] };
    const run = async (answer: () => unknown) => {
      f.call.mockClear();
      f.call.mockImplementation(async (role: string, req, _ctx, deps) => {
        const r = await deps.loadRoute();
        return { result: role === "deck.council" && asked(req.prompt).planGaps ? answer() : answers[role], model: { provider: r.primary_provider, model: r.primary_model } };
      });
      for (let i = 0; i < 3; i++) await step();
      expect(f.call.mock.calls.map(c => c[0])).toEqual(["deck.analyst", "deck.council", "deck.council"]);
      expect(asked(f.call.mock.calls[2]![1].prompt).planGaps.missing).toMatchObject([{ term: "Гідросфера" }]);
      expect(deck.generated!.team!.gaps).toBeUndefined();
      return deck.generated!.team!.brief!.slidePlan;
    };
    const fresh = deck;
    expect(await run(() => ({ insert: [extra], offTopic: [] }))).toMatchObject([{ idea: "Олімп" }, { idea: extra.idea, mustShow: ["океан"] }]);
    answers["deck.analyst"] = analyst;
    deck = { ...fresh, generated: { ...fresh.generated!, team: { ...deck.generated!.team!, gaps: [{ term: "Гідросфера", meaning: "" }] } }, retry: { failures: 1, reason: "", at: "" } };
    f.call.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await step();
    expect(deck.generated!.team).toMatchObject({ gaps: undefined, brief: { slidePlan: [{ idea: "Олімп" }, {}] } });
  });

  it("asks the art director only for the scenes of a long passage", async () => {
    answers["deck.review"] = review(); reviewed = true;
    for (let i = 0; i < 2; i++) await step();
    const { visualType: _v, ...bare } = slide;
    deck.generated!.team = { ...deck.generated!.team!, single: true, script: { slides: [slide, bare, slide] as never } };
    reviewed = false;
    await step();
    expect(f.call.mock.calls.at(-1)![0]).toBe("deck.art");
    expect(asked(f.call.mock.calls.at(-1)![1].prompt).slides).toHaveLength(1);
    expect(deck.generated!.plan!.slides).toHaveLength(5);
  });

  it("sends a deck with fixes to the editor once and keeps places only on map slides", async () => {
    reviewed = true;
    answers["deck.review"] = review({ verdict: "revise", fixes: [{ slide: 1, problem: "Немає питання", fix: "Додай питання" }] });
    answers["deck.editor"] = { slides: [{ ...slide, ...visual, visualType: "photo", narration: "А як думаєш?" }] };
    for (let i = 0; i < 4; i++) await step();
    expect(deck.generated?.plan).toBeUndefined();
    await step();
    expect(f.call.mock.calls.at(-1)![0]).toBe("deck.editor");
    expect(asked(f.call.mock.calls.at(-1)![1].prompt).review.fixes).toHaveLength(1);
    expect(deck.generated?.team?.edited).toBe(true);
    expect(deck.generated?.plan?.slides[1]).toMatchObject({ narration: "А як думаєш?", visualType: "photo", places: [] });
  });

  it("retries a temporary failure once, then hands the role to its reserve model", async () => {
    f.call.mockRejectedValueOnce(new ProviderError("overloaded", "gemini", 503, true));
    await expect(step()).rejects.toThrow("overloaded");
    deck = { ...deck, retry: { failures: 1, reason: "", at: "" } };
    f.call.mockRejectedValueOnce(new ProviderError("overloaded", "gemini", 503, true));
    await step();
    expect(deck.generated?.team?.fallback).toEqual(["analyst"]);
    await step();
    expect(deck.generated?.team?.models?.analyst).toBe("openai/gpt-5.4");
  });

  it("gives every role the shared charter about an 11–12-year-old and the picture rules where pictures are judged", () => {
    for (const role of ["analyst", "council", "teacher", "art", "review", "editor"] as const) expect(deckTeamSystem(role)).toContain("11–12 років");
    expect(deckTeamSystem("art")).toContain("піраміди");
    // D-147: the teacher writes the screen and the narration together, so it knows the picture rules
    // and writes for the ear; the analyst does neither.
    expect(deckTeamSystem("teacher")).toContain("піраміди");
    expect(deckTeamSystem("teacher")).toContain("словами в правильному відмінку");
    expect(deckTeamSystem("analyst")).not.toContain("піраміди");
  });

  it("writes a long lesson in parts and edits only the parts that have fixes (D-145)", async () => {
    reviewed = true;
    const plan = Array.from({ length: 20 }, (_, i) => ({ purpose: "пояснення", idea: `Думка ${i + 1}`, image: "x", mustShow: [] }));
    answers["deck.council"] = { ...(answers["deck.council"] as object), slidePlan: plan };
    const teacherCalls: { from: number; to: number; previous: number }[] = [];
    f.call.mockImplementation(async (role: string, req: { prompt: PromptContent }, _ctx, deps) => {
      const r = await deps.loadRoute();
      const prompt = asked(req.prompt);
      let result = answers[role];
      if (role === "deck.teacher") {
        teacherCalls.push({ from: prompt.part.from, to: prompt.part.to, previous: prompt.part.previousSlides.length });
        result = { slides: Array.from({ length: prompt.part.to - prompt.part.from + 1 }, (_, i) => ({ ...slide, heading: `Слайд ${prompt.part.from + i}` })) };
      }
      if (role === "deck.art") result = { visuals: prompt.slides.map(() => visual) };
      if (role === "deck.editor") result = { slides: prompt.slides.map((s: object) => ({ ...s, quiz: noQuiz, narration: "Виправлено" })) };
      return { result, model: { provider: r.primary_provider, model: r.primary_model } };
    });
    answers["deck.review"] = review({ verdict: "revise", fixes: [{ slide: 12, problem: "Сухо", fix: "Додай приклад" }] });
    for (let i = 0; i < 7; i++) await step();
    // D-212: parts of 8 slides, so one call never runs into the time or output limit.
    expect(teacherCalls).toEqual([{ from: 1, to: 8, previous: 0 }, { from: 9, to: 16, previous: 8 }, { from: 17, to: 20, previous: 16 }]);
    expect(deck.generated?.team?.script?.slides).toHaveLength(20);
    const slides = deck.generated?.plan?.slides.slice(1, -1) ?? [];
    expect(slides).toHaveLength(20);
    // D-253: only slide 12 went to the editor, with its neighbours to read; all other slides kept their text.
    const sent = asked(f.call.mock.calls.find(c => c[0] === "deck.editor")![1].prompt);
    expect(sent.slides).toHaveLength(1);
    expect(sent.part.slideNumbers).toEqual([12]);
    expect(sent.neighbours.map((n: { slide: number }) => n.slide)).toEqual([11, 13]);
    expect(slides.filter(s => s.narration === "Виправлено")).toHaveLength(1);
    expect(f.call.mock.calls.filter(c => c[0] === "deck.editor")).toHaveLength(1);
    expect(slides[11]!.narration).toBe("Виправлено");
    expect(slides[0]!.narration).toBe(slide.narration);
    expect(slides[11]!.narration).toBe("Виправлено");
    expect(deck.generated?.team?.edited).toBe(true);
  });

  it("never lets an older route row cut the output limit of a longer deck", async () => {
    const original = f.route.getMockImplementation()!;
    f.route.mockImplementation(async () => { const r = await original(); return { ...r, data: { ...r.data, params: { max_tokens: 4000 } } }; });
    answers["deck.review"] = review();
    await step();
    expect((await f.call.mock.calls[0]![3].loadRoute()).params.max_tokens).toBe(DECK_TEAM_ROUTES.analyst.maxTokens);
  });

  it("gives the long writers room to think and finish: 32000 tokens, 250 s (D-212)", async () => {
    const original = f.route.getMockImplementation()!;
    f.route.mockImplementation(async () => { const r = await original(); return { ...r, data: { ...r.data, params: { max_tokens: 14000, timeout_ms: 170000 } } }; });
    const route = await seededRoute("family", "deck.teacher", DECK_TEAM_ROUTES.teacher, DECK_TEAM_ROUTES.teacher.timeoutMs);
    expect(route.params.max_tokens).toBe(32000);
    expect(route.params.timeout_ms).toBe(250_000);
  });

  it("keeps a code-drawn diagram only with 2+ parts and turns an empty one into a picture (D-147)", async () => {
    const steps = { layout: "steps", items: [{ title: "Вкладка «Вставлення»", note: "Знайди її вгорі" }, { title: "Аудіо", note: "Обери файл" }, { title: " ", note: "" }] };
    answers["deck.council"] = { ...(answers["deck.council"] as object), slidePlan: [{ purpose: "пояснення", idea: "Кроки", image: "кроки", mustShow: [] }] };
    answers["deck.teacher"] = { slides: [{ ...slide, visualType: "diagram", places: [], imagePrompt: "", diagram: steps }] };
    for (let i = 0; i < 3; i++) await step();
    answers["deck.teacher"] = { slides: [slide] };
    expect(deck.generated?.plan?.slides[1]).toMatchObject({ visualType: "diagram", diagram: { layout: "steps", items: [{ title: "Вкладка «Вставлення»" }, { title: "Аудіо" }] } });
    expect(cleanDiagram({ layout: "compare", items: [{ title: "Пауза", note: "" }] }).items).toEqual([]);
  });
});

it("uses saved lesson materials directly for a presentation without a text lesson", async () => {
  deck.generated = { href: "", wishes: "", source: "Витяг із підручника про мультимедіа" };
  await step();
  expect(f.material).not.toHaveBeenCalled();
  expect(asked(f.call.mock.calls[0]![1].prompt).lesson).toContain("Витяг із підручника");
});

it("shows parent feedback and old slide references to all roles including the reviewer", async () => {
  deck.generated = { ...deck.generated!, revisionNotes: "Слайд 4: скороти підпис.", previousOutline: "4. Підпис" };
  answers["deck.review"] = review(); reviewed = true;
  for (let i = 0; i < 4; i++) await step();
  for (const [_role, request] of f.call.mock.calls) {
    expect(asked(request.prompt)).toMatchObject({ parentFeedback: "Слайд 4: скороти підпис.", previousOutline: "4. Підпис" });
  }
});

describe("maths modules (D-159)", () => {
  const board = [{ note: "1)", tex: "50\\,000\\cdot 0{,}08=4000" }, { note: "Відповідь: 4000 грн", tex: "" }];
  const noSketch = { svg: "", labels: [] };
  const mathSlide = { ...slide, visualType: "none", places: [], heading: "Задача № 131", board, figure: "", sketch: noSketch };
  beforeEach(() => {
    reviewed = true;
    deck.generated = { href: "/math-course-v2/x", wishes: "", source: "Задача № 131 …", math: { format: "problems", problems: ["131"], figures: { figure_03: { path: "fam/f.webp", alt: "Малюнок 3" } } } };
    answers["deck.teacher"] = { slides: [mathSlide, { ...mathSlide, heading: "Малюнок", board: [], figure: "figure_03" }, { ...mathSlide, heading: "Неправильно", board: [{ note: "", tex: "7\\cdot 8=54" }] }] };
  });

  it("gives every role the maths rules, keeps boards and textbook figures, and sends wrong arithmetic to the editor", async () => {
    answers["deck.review"] = review();
    for (let i = 0; i < 5; i++) await step();
    expect(f.call.mock.calls[0]![1].system).toContain("Головне в математиці");
    expect(f.call.mock.calls[2]![1].system).toContain("Формат «Розв’язування задач»");
    expect(f.call.mock.calls[2]![1].system).toContain("сторінка шкільного зошита");
    expect(asked(f.call.mock.calls[2]![1].prompt).workedExamples).toBe(deck.generated!.source);
    expect(asked(f.call.mock.calls[2]![1].prompt).figures).toEqual([{ key: "figure_03", alt: "Малюнок 3" }]);
    const team = deck.generated!.team!;
    expect(team.script!.slides[0]!.board).toEqual(board);
    // 7 · 8 = 54 is computed by code: the review gets a fix for slide 3 and the editor runs.
    expect(team.review!.verdict).toBe("revise");
    expect(team.review!.fixes).toEqual([
      expect.objectContaining({ slide: 3, problem: expect.stringContaining("7\\cdot 8=54") }),
      // D-165: a problem without a drawing is sent back too (slide 2 shows the textbook figure).
      expect.objectContaining({ slide: 1, problem: expect.stringContaining("без рисунка") }),
    ]);
    expect(deck.generated!.plan).toBeUndefined();
  });

  it("asks the editor once more when the worked calculations are gone, then finishes instead of stopping (#414)", async () => {
    answers["deck.review"] = review();
    for (let i = 0; i < 5; i++) await step();
    const emptied = () => {
      const team = deck.generated!.team!;
      const flagged = team.draft!.slides.filter((_, i) => team.review!.fixes.some(x => x.slide === i + 1));
      return { slides: flagged.map(s => ({ ...(s as object), quiz: noQuiz, board: [], sketch: noSketch })) };
    };
    answers["deck.editor"] = emptied();
    await step();
    expect(deck.generated!.team!.numbersFixed).toBe(true);
    expect(deck.generated!.team!.review!.fixes[0]!.problem).toContain("розв’язання");
    expect(deck.generated!.plan).toBeUndefined();
    answers["deck.editor"] = emptied();
    await step();
    // The lesson is still finished; publish.ts keeps its video off YouTube.
    const { plan, math } = deck.generated!;
    expect(plan!.slides.length).toBeGreaterThan(0);
    expect(solutionFixes(plan!.slides, math!)).not.toEqual([]);
  });

  it("gives the editor one extra pass when its numbers are still wrong, then finishes (D-180)", async () => {
    answers["deck.review"] = review();
    for (let i = 0; i < 5; i++) await step();
    const draft = (deck.generated!.team!.draft!.slides as { heading: string; board: { note: string; tex: string }[] }[]).map(s => ({ ...s, quiz: noQuiz, sketch: noSketch }));
    // D-253: the editor gets and returns only the slides with remarks.
    const flagged = draft.filter((_, i) => deck.generated!.team!.review!.fixes.some(x => x.slide === i + 1));
    answers["deck.editor"] = { slides: flagged };
    await step();
    let team = deck.generated!.team!;
    expect(team.numbersFixed).toBe(true);
    expect(team.edited).toBe(false);
    expect(team.review!.fixes).toEqual([expect.objectContaining({ slide: 3, problem: expect.stringContaining("7\\cdot 8=54") })]);
    expect(deck.generated!.plan).toBeUndefined();
    answers["deck.editor"] = { slides: draft.filter(s => s.heading === "Неправильно").map(s => s.heading === "Неправильно" ? { ...s, board: [{ note: "", tex: "7\\cdot 8=56" }] } : s) };
    await step();
    team = deck.generated!.team!;
    expect(team.edited).toBe(true);
    expect(deck.generated!.plan!.slides.some(s => s.board?.some(b => b.tex === "7\\cdot 8=56"))).toBe(true);
  });

  it("draws board slides without paid pictures and a figure slide with the textbook picture", async () => {
    const sketch = { svg: '<rect x="100" y="100" width="600" height="400"/>', labels: [{ text: "50 000 грн", x: 400, y: 80 }] };
    answers["deck.teacher"] = { slides: [{ ...mathSlide, sketch }, { ...mathSlide, heading: "Малюнок", board: [], figure: "figure_03" }] };
    answers["deck.review"] = review();
    for (let i = 0; i < 5; i++) await step();
    const [, first, second] = deck.generated!.plan!.slides;
    expect(first).toEqual(expect.objectContaining({ board, sketch: { ...sketch, figures: [] }, visualType: "none", visual: { kind: "none" }, imagePrompt: "" }));
    expect(second).toEqual(expect.objectContaining({ figure: "figure_03", visualType: "photo", visual: { kind: "photo", path: "fam/f.webp", credit: "Рисунок з підручника" }, caption: "Малюнок 3" }));
  });
});

describe("cheaper calls (D-253)", () => {
  beforeEach(() => { reviewed = true; answers["deck.teacher"] = { slides: [slide] }; });
  const low = { facts: 5, coverage: 5, age: 5, pedagogy: 3, voice: 2, visuals: 5 };
  const fix = (slide: number) => ({ slide, problem: "p", fix: "f" });
  it("rewrites only the named slides even with low scores, up to 8 per call", () => {
    expect(editorPart(review({ verdict: "revise", scores: low, fixes: [fix(3), fix(30), fix(3)] }), 44, 0)).toEqual({ to: 44, numbers: [3, 30] });
    const many = review({ verdict: "revise", fixes: Array.from({ length: 10 }, (_, i) => fix(i * 2 + 1)) });
    expect(editorPart(many, 44, 0)).toEqual({ to: 16, numbers: [1, 3, 5, 7, 9, 11, 13, 15] });
    expect(editorPart(many, 44, 16)).toEqual({ to: 44, numbers: [17, 19] });
  });
  it("rewrites the whole deck when the review names no real slide", () => {
    expect(editorPart(review({ scores: low, fixes: [fix(0)] }), 10, 0)).toEqual({ to: 8, numbers: [1, 2, 3, 4, 5, 6, 7, 8] });
    expect(editorPart(review({ scores: low, fixes: [fix(0)] }), 10, 8)).toEqual({ to: 10, numbers: [9, 10] });
    expect(editorPart(review({ scores: low, fixes: [fix(0)] }), 10, 0, true)).toEqual({ to: 10, numbers: [] });
    expect(editorPart(review(), 10, 0)).toEqual({ to: 10, numbers: [] });
  });
  it("caches the teacher's unchanging material and asks GPT for the half-price tier, but not on a retry", async () => {
    answers["deck.review"] = review({ verdict: "revise", fixes: [fix(1)] });
    answers["deck.editor"] = { slides: [slide] };
    for (let i = 0; i < 4; i++) await step();
    const prompt = f.call.mock.calls[2]![1].prompt;
    expect(prompt[0].cache_control).toEqual({ type: "ephemeral" });
    expect(JSON.parse(prompt[0].text)).toHaveProperty("brief");
    expect(prompt[1].cache_control).toBeUndefined();
    expect(JSON.parse(prompt[1].text).part.from).toBe(1);
    expect((await f.call.mock.calls[2]![3].loadRoute()).params.service_tier).toBeUndefined();
    expect((await f.call.mock.calls[3]![3].loadRoute()).params).toMatchObject({ service_tier: "flex", timeout_ms: 250_000 });
    deck = { ...deck, retry: { failures: 1, reason: "", at: "" } };
    await step();
    expect((await f.call.mock.calls[4]![3].loadRoute()).params.service_tier).toBeUndefined();
  });
});

describe("cleanNarration (D-172)", () => {
  it("drops a stage direction for the artist and keeps the lesson text", () => {
    expect(cleanNarration("Подивись на цю дівчинку. На картинці має бути зображена дівчинка біля моря. Вона дуже спокійна!")).toBe("Подивись на цю дівчинку. Вона дуже спокійна!");
  });
  it("keeps the narration as written when nothing else would be left", () => {
    expect(cleanNarration("На картинці має бути зображена дівчинка.")).toBe("На картинці має бути зображена дівчинка.");
    expect(cleanNarration("Звичайний текст. Без ремарок!")).toBe("Звичайний текст. Без ремарок!");
  });
});

describe("D-195 examples", () => {
  it("keeps a real example readable and drops an empty one", async () => {
    const { cleanExample } = await import("./team");
    expect(cleanExample({ kind: "none", language: "", source: "x", highlight: [], showResult: false, result: "" })).toBeUndefined();
    expect(cleanExample({ kind: "code", language: "html", source: "  \n", highlight: [], showResult: true, result: "" })).toBeUndefined();
    // D-265: a table under a text example keeps whole rows («Games|Frisbe» was cut mid-word).
    const rows = ["Section|What's included", ...["Menu", "Supplies", "Timeline", "Games", "Extra"].map(name => `${name}|${"item, ".repeat(11)}end`)];
    const cut = cleanExample({ kind: "text", language: "", source: "Plan.", highlight: [], showResult: false, result: rows.join("\n") })!.result.split("\n");
    expect(cut.length).toBeGreaterThan(3);
    expect(rows.slice(0, cut.length)).toEqual(cut);
    const code = cleanExample({ kind: "code", language: "HTML", source: "\n<p>\n\tПривіт</p>   \n" + "<br>\n".repeat(30), highlight: ["<p>", "немає"], showResult: true, result: "" })!;
    expect(code.language).toBe("html");
    expect(code.source.split("\n")).toHaveLength(18);
    expect(code.source.startsWith("<p>\n  Привіт</p>")).toBe(true);
    expect(code.highlight).toEqual(["<p>"]);
    const text = cleanExample({ kind: "text", language: "Приклад", source: " Прилетіли   шпаки. ", highlight: ["шпаки"], showResult: true, result: "Підмет" })!;
    expect(text).toMatchObject({ source: "Прилетіли шпаки.", showResult: false });
  });

  it("shows the example instead of a paid picture in the final plan", async () => {
    const { finalPlan } = await import("./team");
    const slide = { heading: "Тег p", takeaway: "Абзац", caption: "", visualType: "illustration" as const, places: [], photoQuery: "", imagePrompt: "a page", diagram: { layout: "cards" as const, items: [] },
      example: { kind: "code" as const, language: "html", source: "<p>Привіт</p>", highlight: [], showResult: true, result: "" }, narration: "Подивись на рядок." };
    const plain = { ...slide, heading: "Без прикладу", example: { kind: "none" as const, language: "", source: "", highlight: [], showResult: false, result: "" } };
    const plan = finalPlan("HTML", [slide, plain]);
    expect(plan.slides[1]).toMatchObject({ visual: { kind: "example" }, example: { source: "<p>Привіт</p>" } });
    expect(plan.slides[2]!.visual).toBeUndefined(); expect(plan.slides[2]!.example).toBeUndefined();
    // Drafts saved before D-195 have no example field and still give a plan.
    const { example: _e, ...old } = plain;
    expect(finalPlan("HTML", [old]).slides).toHaveLength(3);
  });
});

describe("D-222: adult course charter", () => {
  it("replaces the school charter for adult course modules", () => {
    for (const role of ["analyst", "council", "teacher", "art", "review", "editor"] as const) {
      const system = deckTeamSystem(role, { audience: "adult" });
      expect(system).not.toContain("учениці 6 класу");
      expect(system).not.toContain("Уривки твору, які є в матеріалі уроку");
      expect(system).toContain("андрагогіка");
    }
    expect(deckTeamSystem("teacher")).toContain("11–12 років");
  });
  it("gives the writer and the editor of a legacy adult module the author's exact prompts (D-264)", async () => {
    reviewed = true;
    const source = "Запит 1\nПостав мені до 5 запитань.";
    deck = { ...deck, generated: { ...deck.generated!, source, course: { audience: "adult" } } };
    answers["deck.review"] = review({ verdict: "revise", fixes: [{ slide: 1, problem: "Запит змінено", fix: "Поверни текст автора" }] });
    answers["deck.editor"] = { slides: [{ ...slide, ...visual }] };
    for (let i = 0; i < 8 && !f.call.mock.calls.some(c => c[0] === "deck.editor"); i++) await step();
    for (const role of ["deck.teacher", "deck.editor"]) {
      const request = f.call.mock.calls.find(c => c[0] === role)![1];
      expect(asked(request.prompt).authorMaterial).toBe(source);
      expect(request.system).toContain("точний текст");
    }
  });
  it("holds an incomplete new adult author part rather than silently leaving out planned content", async () => {
    deck.generated!.course = { audience: "adult" };
    await step(); // analyst
    await step(); // council
    expect(deck.generated!.team!.single).toBe(true);
    deck.generated!.team!.brief!.slidePlan = [{ purpose: "практика", idea: "Олімп", image: "Mount Olympus", mustShow: ["гора"] }];
    answers["deck.teacher"] = { slides: [slide, slide] };
    try {
      await step();
      expect(deck).toMatchObject({ state: "error" });
      expect(deck.generated!.plan).toBeUndefined();
      expect(f.call.mock.calls.map(c => c[0])).toEqual(["deck.analyst", "deck.council", "deck.teacher"]);
    } finally { answers["deck.teacher"] = { slides: [slide] }; }
  });
  it("keeps a child's lesson, a news issue and a whole book out of the writer's prompt", () => {
    expect(authorMaterialNote("Текст", undefined)).toEqual({});
    expect(authorMaterialNote("Текст", { audience: "adult", news: true } as never)).toEqual({});
    expect(authorMaterialNote("я".repeat(40_001), { audience: "adult" })).toEqual({});
  });
});

describe("ukrainianTextFixes (D-237)", () => {
  it("sends English slides with Ukrainian text back to the editor", () => {
    const fixes = ukrainianTextFixes([
      { heading: "Voice chat", takeaway: "Talk, don't type", narration: "Picture a hallway." },
      { heading: "Hands full", takeaway: "Speak instead", narration: "Уяви коридор. Ти тримаєш дві панелі." },
      { heading: "Example", takeaway: "A request", narration: "Try this.", example: { source: "Prompt", result: "Відповідь" } },
    ]);
    expect(fixes.map(f => f.slide)).toEqual([2, 3]);
  });
});

it("keeps a scheme ordered together with a board: the voice speaks about it", async () => {
  const { finalPlan } = await import("./team");
  const two = { layout: "compare" as const, items: [{ title: "«+» — знак дії", note: "додаємо" }, { title: "«−» — знак числа", note: "від’ємне" }] };
  const slide = { heading: "Навіщо дужки?", takeaway: "Т", caption: "", narration: "Подивись на схему.", visualType: "diagram", photoQuery: "", imagePrompt: "", places: [], board: [{ note: "Запис:", tex: "-2+(-3)" }], figure: "", diagram: two };
  const plan = finalPlan("Дужки", [slide], {}, { format: "theory" } as never);
  expect(plan.slides[1]!.diagram).toEqual(two);
  expect(plan.slides[1]!.board).toHaveLength(1);
});

describe("independent paid role routing", () => {
  it("selects the configured independent provider, or holds before a paid call", async () => {
    const config = route("deck.review");
    const primary = config.primary_provider;
    const fallback = config.fallback_provider;
    f.call.mockImplementation(async (_role, _req, _ctx, deps) => {
      const r = await deps.loadRoute();
      return { result: { ok: true }, model: { provider: r.primary_provider, model: r.primary_model } };
    });
    const ask = { system: "review", prompt: "draft", schema: z.object({ ok: z.boolean() }) };
    const answer = await callDeckTeam("family", "deck", "review", false, ask, 0, false, {}, [primary]);
    expect(answer.model).toBe(`${fallback}/${config.fallback_model}`);
    expect(f.call).toHaveBeenCalledTimes(1);
    await expect(callDeckTeam("family", "deck", "review", false, ask, 0, false, {}, [primary, fallback])).rejects.toBeInstanceOf(DeckRoleConflictError);
    await expect(callDeckTeam("family", "deck", "review", true, ask, 0, false, {}, [primary])).rejects.toBeInstanceOf(DeckRoleConflictError);
    expect(f.call).toHaveBeenCalledTimes(1);
  });
});
