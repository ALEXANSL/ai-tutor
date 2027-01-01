import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { ZodType } from "zod";
import type { NarratedDeck } from "@/lib/narrated-deck";
import type { LessonSlide } from "@/lib/lesson-slide-plan";
import type { JobHandler } from "@/server/jobs/runner";

/**
 * D-268 (Alex 2027-01-01: «виявити зациклювання, чітко прописати та перевірити всі алгоритми роботи», «не робити
 * досліди за мій рахунок»): the whole way of a lesson from order to voice, with invented agents instead of paid
 * ones. The stubborn ones never agree and never improve anything: the lesson must still end, and the number of
 * paid calls of each role has a ceiling. The same ceilings are written in docs/agents/lesson-pipeline.md.
 */
const f = vi.hoisted(() => ({ register: vi.fn(), call: vi.fn(), vision: vi.fn(), visual: vi.fn(), redraw: vi.fn(), check: vi.fn(), voice: vi.fn(), voiceCheck: vi.fn(), research: vi.fn(), state: { deck: null as unknown, files: new Map<string, unknown>() } }));
vi.mock("server-only", () => ({}));
vi.mock("./slots", () => ({ deckSlotsBusy: async () => false, deckWaitSeconds: () => 25 }));
vi.mock("./lesson-deck", () => ({ scheduleDeck: vi.fn() }));
vi.mock("./store", () => ({
  DECK_TYPE: "presentation.deck", WORK_TYPE: "presentation.prepare", getDeck: async () => f.state.deck, pdfPath: () => "slides.pdf", pptxPath: () => "lesson.pptx",
  updateDeck: async (_f: string, _i: string, prev: NarratedDeck, patch: Partial<NarratedDeck>) => (f.state.deck = JSON.parse(JSON.stringify({ ...prev, ...patch, revision: prev.revision + 1 }))),
}));
vi.mock("./backup", () => ({ loadDeckBackup: async () => null, removeDeckBackup: vi.fn(), saveDeckBackup: vi.fn(), loadDeckWork: async () => null, saveDeckWork: vi.fn(), removeDeckWork: vi.fn() }));
vi.mock("./lesson-content", () => ({ lessonSlideSource: async () => "Текст уроку про замки" }));
vi.mock("./visuals", () => ({ DECK_IMAGES_PER_STEP: 3, prepareSlideVisual: f.visual, redrawPicture: f.redraw, freeSlidePhoto: vi.fn(), loadDeckImage: async () => Buffer.from("jpeg") }));
vi.mock("./slide-check", () => ({ SLIDE_CHECK_PAGES: 8, FIXABLE_KINDS: new Set(["overflow"]), checkSlidePages: f.check, fitSlideTexts: async (_f: string, _i: string, plan: unknown) => plan }));
vi.mock("./design", () => ({ buildLessonPptx: async (_t: string, plan: { slides: unknown[] }) => { f.state.files.set("pages", plan.slides.length); return Buffer.from("pptx"); } }));
vi.mock("./notes", () => ({ speakerNotes: () => Array.from({ length: f.state.files.get("pages") as number }, () => ""), narrationFromNotes: () => null }));
vi.mock("./convert", () => ({ renderDeckPdf: async () => { const pdf = await PDFDocument.create(); for (let i = 0; i < (f.state.files.get("pages") as number); i++) pdf.addPage(); return Buffer.from(await pdf.save()); } }));
vi.mock("./video", () => ({ renderDeckVideoStep: vi.fn(), cleanDeckVideoParts: vi.fn(), VideoToolMissing: class extends Error {} }));
vi.mock("@/server/jobs/runner", () => ({ registerJobHandler: f.register }));
vi.mock("@/server/homework/model", () => ({ callHomeworkModel: vi.fn() }));
vi.mock("@/server/drive/google", async original => ({ ...await original<typeof import("@/server/drive/google")>(), downloadFile: vi.fn() }));
vi.mock("@/server/drive/oauth", () => ({ getUserAccessToken: async () => "t" }));
vi.mock("@/server/studio/gemini", () => ({ geminiStudio: vi.fn() }));
vi.mock("@/server/quality/rules", () => ({ ownerRules: async () => "", qualitySettings: async () => ({ research: true, recheck: true, rules: "" }) }));
vi.mock("@/server/quality/research", () => ({ researchBrief: f.research }));
vi.mock("@/server/ai/router", () => ({ callStructured: f.call, callVisionStructured: f.vision, defaultRouterDeps: { providers: { structured: {} } } }));
vi.mock("@/server/lessons/narration", () => ({ requestNarration: f.voice }));
vi.mock("@/server/audiobooks/storage", () => ({ audioExists: async () => false, saveAudioBytes: vi.fn() }));
vi.mock("./voice-check", async original => ({ ...await original<typeof import("./voice-check")>(), voiceCheckedNarration: async (...args: unknown[]) => ({ audio: await f.voice(...args), check: f.voiceCheck() }) }));
vi.mock("@/server/voice-settings", () => ({ defaultNarrationVoice: async () => "v" }));
vi.mock("@/server/ai/providers/elevenlabs", () => ({ elevenLabsCharactersLeft: async () => 1_000_000 }));
vi.mock("@/server/env", () => ({ getServerSecret: () => "key" }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({
  from: () => ({ upsert: async () => ({ error: null }) }),
  storage: { getBucket: async () => ({ data: { public: false } }), from: () => ({ upload: async (path: string, body: Uint8Array) => { f.state.files.set(path, body); return { error: null }; }, download: async (path: string) => ({ data: new Blob([f.state.files.get(path) as Uint8Array<ArrayBuffer>]), error: null }) }) },
}) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => {
  let role = "";
  const answer: Record<string, unknown> = {
    maybeSingle: async () => ({ data: { name_uk: "Історія", role, primary_provider: "openai", primary_model: "m", fallback_provider: "anthropic", fallback_model: "r", params: {} }, error: null }),
    limit: async () => ({ data: [], error: null }), returns: async () => ({ data: [], error: null }),
    eq: (column: string, value: string) => { if (column === "role") role = value; return answer; },
  };
  for (const k of ["select", "gte", "in", "order"]) answer[k] = () => answer;
  return answer;
} }));
import { ProviderError, type PromptContent } from "@/server/ai/types";
import { slidePlanSchema } from "@/lib/lesson-slide-plan";
import { deckDecision } from "@/server/studio/supervisor";
import { NO_ANSWER } from "./retry";
import { registerDeckJobs } from "./workflow";

const asked = (prompt: PromptContent) => typeof prompt === "string" ? JSON.parse(prompt) : Object.assign({}, ...prompt.map(b => JSON.parse(b.text)));
const noExample = { kind: "none", language: "", source: "", highlight: [], showResult: false, result: "" };
const idea = (n: number) => `Думка ${["перша", "друга", "третя", "четверта"][n % 4]} про мур і вежу ${n}`;
const slide = (n: number, extra: object = {}) => ({
  heading: `Замок ${n}`, takeaway: `Навіщо мур номер ${n}`, screen: "Замок", mustShow: ["кам’яна вежа"], example: noExample, narration: `Вежа стояла на горі, і варта бачила дорогу здалеку. Це думка ${n}.`,
  visualType: "illustration", places: [], map: { route: false, areas: [] }, sketch: { svg: "", labels: [], figures: [] }, photoQuery: "", imagePrompt: `a stone tower on a hill, view ${n}`, diagram: { layout: "cards", items: [] }, caption: "Вежа", quiz: { options: [], correct: 0, reveal: false }, ...extra,
});
const scores = { facts: 5, age: 5, safety: 5, clarity: 5, visuals: 5 };
const SLIDES = 24;
interface Agents { /** Each of these never agrees or never improves anything. */ author?: boolean; reviewer?: boolean; eyes?: boolean; rendered?: boolean; voiceBad?: boolean; broken?: (role: string, n: number) => Error | undefined }

let calls: Record<string, number>, handler: JobHandler;
const count = (name: string) => (calls[name] = (calls[name] ?? 0) + 1);
const deck = () => f.state.deck as NarratedDeck;
const paid = () => Object.values(calls).reduce((a, b) => a + b, 0);

function agents({ author = false, reviewer = false, eyes = false, rendered = false, voiceBad = false, broken }: Agents = {}) {
  const fail = (name: string) => { const n = count(name), error = broken?.(name, n); if (error) throw error; };
  const answer = (role: string, name: string, make: () => unknown) => {
    fail(name);
    return { result: make(), model: { provider: "test", model: role }, sources: [] };
  };
  f.call.mockImplementation(async (role: string, req: { prompt: PromptContent; schema: ZodType }) => {
    const given = reply(role, asked(req.prompt));
    // As with the real models, only the fields of the answer form come back.
    return { ...given, result: req.schema.parse(given.result) };
  });
  const reply = (role: string, q: ReturnType<typeof asked>) => {
    if (role === "deck.analyst") return answer(role, "analyst", () => ({ subject: "Історія", topic: "Замки", textbookGoals: [], keyFacts: [], terms: author ? [{ term: "Барбакан", meaning: "укріплення" }] : [], people: [], places: [], dates: [], quotes: [], doubts: [], readings: [] }));
    // A stubborn council does not add the forgotten term even when asked.
    if (role === "deck.council" && q.planGaps) return answer(role, "gaps", () => ({ insert: [], offTopic: [] }));
    if (role === "deck.council") return answer(role, "council", () => ({ goals: { know: [], understand: [], able: [] }, bigIdeas: [], misconceptions: [], hook: "", promise: ["навіщо замкам мури"], associations: [], emotionalArc: "", ageNotes: "", expertNotes: "", slidePlan: Array.from({ length: SLIDES }, (_, i) => ({ purpose: "пояснення", idea: idea(i), image: "вежа", mustShow: ["вежа"] })), checkQuestions: [] }));
    const wrong = author ? { mustShow: [], narration: "Подивись на карту: ось вежа." } : {};
    if (role === "deck.teacher") return answer(role, q.correct ? "redo" : "teacher", () => ({ slides: (q.correct ? q.correct.slideNumbers as number[] : Array.from({ length: q.part.to - q.part.from + 1 }, (_, i) => q.part.from + i)).map(n => slide(n, wrong)) }));
    if (role === "deck.editor") return answer(role, "editor", () => ({ slides: (q.slideNumbers as number[]).map(n => slide(n, reviewer || eyes ? { imagePrompt: `a stone tower, attempt ${count("-")}` } : {})) }));
    if (role === "deck.review" && q.remarks) return answer(role, "recheck", () => ({ remarks: (q.remarks as { n: number }[]).map(({ n }) => ({ n, solved: !reviewer, left: "досі хибно", fix: "інакше" })), newIssues: reviewer ? (q.slides as { slide: number }[]).map(({ slide: n }) => ({ slide: n, severity: "critical", where: "narration", problem: `ще одна помилка ${calls.recheck}`, fix: "виправ" })) : [], removeTogether: [], summary: "" }));
    if (role === "deck.review") return answer(role, "review", () => ({ scores: reviewer ? { ...scores, facts: 1, visuals: 1 } : scores, summary: "", issues: reviewer ? [3, 8, 20].map(n => ({ slide: n, severity: "critical", where: "narration", problem: "помилка", fix: "виправ" })) : [] }));
    throw new Error(`unexpected role ${role}`);
  };
  f.research.mockImplementation(async () => answer("research", "research", () => null) && { summary: "", audience: "", format: "", must: [], nice: [], later: [], methods: [], facts: [], corrections: [], doubtful: [], sources: [], model: "x", web: true, costUsd: 0, at: "" });
  f.vision.mockImplementation(async () => answer("look", "look", () => eyes ? { seen: "Млин", matches: false, problem: "не вежа", writing: true, missing: ["кам’яна вежа"] } : { seen: "Вежа", matches: true, problem: "", writing: false, missing: [] }));
  f.visual.mockImplementation(async () => { fail("picture"); return { kind: "ai", path: `deck-images/${calls.picture}.jpg`, credit: "ШІ" }; });
  // The rule of visuals.ts: a doubtful AI picture is drawn again once in the life of a slide.
  f.redraw.mockImplementation(async (_f, _i, _t, s: LessonSlide) => {
    if (!s.doubt || s.redrawn || s.visual?.kind !== "ai") return undefined;
    count("redraw"); const { seen: _s, doubt: _d, looked: _l, pictureOk: _o, ...rest } = s;
    return { ...rest, visual: { ...s.visual, path: `again-${calls.redraw}.jpg` }, redrawn: true };
  });
  f.check.mockImplementation(async (_f, _i, _pdf, from: number, plan: { slides: unknown[] }) => { fail("slide_check"); return { pages: plan.slides.length, issues: (eyes || rendered) ? [{ slide: from + 2, kind: "content", problem: "не сходиться", fix: "виправ" }] : [] }; });
  f.voice.mockImplementation(async () => { fail("voice"); return { audioBase64: "a" }; });
  f.voiceCheck.mockReturnValue(voiceBad ? { ok: false, problems: ["Wrong words"] } : { ok: true, problems: [] });
}

/** Runs the lesson to its end; a lesson that needs more steps than this is going round in circles. */
async function runLesson(limit = 400) {
  const job = { family_id: "f", id: "job", payload: { deckId: "b12f1a44-d392-4365-afed-95ea8d41b8ab" }, type: "presentation.prepare", attempts: 1, max_attempts: 3 };
  for (let steps = 1; steps <= limit; steps++) {
    const outcome = await handler.run(job, { deadline: Date.now() + 120_000 });
    const now = deck();
    if (now.generated?.plan) expect(slidePlanSchema.safeParse(now.generated.plan).success).toBe(true);
    if (now.state !== "processing" || !outcome) return steps;
  }
  throw new Error(`The lesson goes round in circles: ${JSON.stringify(calls)}`);
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const level of ["warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  calls = {};
  f.state.files.clear();
  registerDeckJobs();
  handler = f.register.mock.calls.find(([type]) => type === "presentation.prepare")![1];
  f.state.deck = { driveId: "", subjectId: "", state: "processing", title: "Замки", revision: 0, slides: [], error: "", published: false, generated: { href: "/l/1", wishes: "", textbook: null } };
});

describe("the whole way of a lesson (D-268)", () => {
  it("a good lesson is written, read, drawn and voiced once", async () => {
    agents();
    await runLesson();
    expect(deck()).toMatchObject({ state: "ready", gate: { status: "passed", round: 1 } });
    expect(deck().generated!.plan!.slides).toHaveLength(SLIDES + 2);
    expect(calls).toEqual({ analyst: 1, research: 1, council: 1, teacher: 3, review: 2, picture: SLIDES, look: SLIDES, slide_check: 4, voice: SLIDES + 2 });
  });

  it.each([
    ["an author whose every slide promises what is not there", { author: true }],
    ["a reviewer who is never content", { reviewer: true }],
    ["pictures and finished slides that are always wrong", { eyes: true }],
    ["all of them together", { author: true, reviewer: true, eyes: true }],
  ] as [string, Agents][])("cannot be kept going round by %s", async (_name, who) => {
    agents(who);
    await runLesson();
    const { "-": _own, ...used } = calls;
    expect(deck().generated!.plan!.slides).toHaveLength(SLIDES + 2);
    if (who.reviewer || who.eyes) {
      expect(deck()).toMatchObject({ state: "error", gate: { status: "held" } });
      expect(used.voice).toBeUndefined();
    }
    // The ceilings of docs/agents/lesson-pipeline.md.
    const parts = Math.ceil(SLIDES / 8);
    expect([used.analyst, used.council, used.gaps ?? 0, used.teacher, used.redo ?? 0].map((n, i) => n! <= [1, 1, 1, parts, parts][i]!)).toEqual([true, true, true, true, true]);
    expect(used.review).toBe(2);
    expect(deck().gate!.qualityFixCycles ?? 0).toBeLessThanOrEqual(2);
    expect(used.editor ?? 0).toBeLessThanOrEqual(2 * Math.ceil((SLIDES + 2) / 8));
    expect((used.picture ?? 0) + (used.redraw ?? 0)).toBeLessThanOrEqual(3 * SLIDES);
    expect(used.slide_check ?? 0).toBeLessThanOrEqual(8);
    expect(used.voice ?? 0).toBeLessThanOrEqual(SLIDES + 2);
  });

  it("a new adult module uses the same bounded pipeline without a duplicate team review", async () => {
    deck().generated!.course = { audience: "adult" };
    agents();
    await runLesson();
    expect(deck()).toMatchObject({ state: "ready", generated: { team: { single: true } }, gate: { status: "passed", round: 1 } });
    expect(calls.review).toBe(2);
    expect(deck().generated!.plan!.slides).toHaveLength(SLIDES + 2);
  });

  it("an adult module with an unresolved critical error never enters media production", async () => {
    deck().generated!.course = { audience: "adult" };
    agents({ reviewer: true });
    await runLesson();
    expect(deck()).toMatchObject({ state: "error", gate: { status: "held" } });
    expect(deck().generated!.plan!.slides).toHaveLength(SLIDES + 2);
    expect(calls.picture).toBeUndefined();
    expect(calls.voice).toBeUndefined();
  });

  it("does not accept a finished PDF that still disagrees with the lesson", async () => {
    agents({ rendered: true });
    await runLesson();
    expect(deck()).toMatchObject({ state: "error", gate: { status: "held" } });
    expect(calls.voice).toBeUndefined();
  });

  it("holds an incorrectly spoken adult recording without accepting it as ready", async () => {
    deck().generated!.course = { audience: "adult" };
    agents({ voiceBad: true });
    await runLesson();
    expect(deck().state).toBe("error");
    expect(deck().slides[0]).toMatchObject({ ready: false, voiceIssues: ["Wrong words"] });
    expect(calls.voice).toBe(1);
  });

  it("goes on through passing failures of every service and pays for no finished step twice", async () => {
    agents({ broken: (_role, n) => n % 2 ? new ProviderError("timeout", "openai", 504, true) : undefined });
    await runLesson();
    expect(deck()).toMatchObject({ state: "ready", gate: { status: "passed" } });
    expect(calls).toMatchObject({ analyst: 2, council: 2, teacher: 6 });
  });

  it("stops when the reviewer never answers in time: such requests may be charged", async () => {
    agents({ broken: role => role === "review" ? new ProviderError("timeout", "openai", 504, true) : undefined });
    await runLesson();
    expect(deck()).toMatchObject({ state: "error", error: NO_ANSWER });
    expect(deckDecision({ error: deck().error, updatedAt: "2026-01-01T00:00:00Z" }, Date.now())).toEqual({ act: "skip" });
    // Two models at most, one request at a time, eight times in a row.
    expect(calls.review).toBeLessThanOrEqual(10);
    expect(calls.picture).toBeUndefined();
  });

  it("keeps the completed visual check batch and stops before voice when the next batch never answers", async () => {
    agents({ broken: (role, n) => role === "slide_check" && n > 1 ? new ProviderError("timeout", "openai", 504, true) : undefined });
    await runLesson();
    expect(deck()).toMatchObject({ state: "error", error: NO_ANSWER, generated: { slideCheck: { next: 8 } } });
    expect(deckDecision({ error: deck().error, updatedAt: "2026-01-01T00:00:00Z" }, Date.now())).toEqual({ act: "skip" });
    expect(calls.slide_check).toBe(9);
    expect(calls.voice).toBeUndefined();
  });

  it("waits an hour between tries when an account is empty, and asks no other agent meanwhile", async () => {
    agents({ broken: role => role === "council" ? new ProviderError("no money", "anthropic", 400, false, "quota") : undefined });
    await expect(runLesson(12)).rejects.toThrow("round in circles");
    expect(deck().retry).toMatchObject({ reason: expect.stringContaining("Claude") });
    expect(calls).toMatchObject({ analyst: 1, research: 1 });
    expect(paid() - calls.council!).toBe(2);
  });
});
