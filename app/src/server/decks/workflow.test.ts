import { newGate } from "@/lib/release-gate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { NarratedDeck } from "@/lib/narrated-deck";
import type { JobHandler } from "@/server/jobs/runner";

const f = vi.hoisted(() => ({
  author: vi.fn(), team: vi.fn(), design: vi.fn(),
  register: vi.fn(), get: vi.fn(), update: vi.fn(), vision: vi.fn(), voice: vi.fn(), exists: vi.fn(), save: vi.fn(),
  source: vi.fn(), render: vi.fn(), visual: vi.fn(), free: vi.fn(), image: vi.fn(), notes: vi.fn(), download: vi.fn(), upload: vi.fn(), look: vi.fn(), check: vi.fn(), fit: vi.fn(), left: vi.fn(), video: vi.fn(), cleanup: vi.fn(), busy: vi.fn(),
}));
vi.mock("./slots", () => ({ deckSlotsBusy: f.busy, deckWaitSeconds: () => 25 }));
vi.mock("@/server/jobs/runner", () => ({ registerJobHandler: f.register }));
vi.mock("./store", () => ({ getDeck: f.get, updateDeck: f.update, pdfPath: () => "family/slides.pdf", pptxPath: () => "family/lesson.pptx", WORK_TYPE: "presentation.prepare" }));
vi.mock("@/server/homework/model", () => ({ callHomeworkModel: f.author }));
vi.mock("./team", async original => ({ cleanDiagram: (await original<typeof import("./team")>()).cleanDiagram, runDeckTeamStep: f.team }));
vi.mock("./look", () => ({ DECK_LOOKS_PER_STEP: 4, lookAtSlide: f.look }));
vi.mock("./slide-check", () => ({ SLIDE_CHECK_PAGES: 8, FIXABLE_KINDS: new Set(["overflow", "broken_word", "overlap"]), checkSlidePages: f.check, fitSlideTexts: f.fit }));
vi.mock("./design", () => ({ buildLessonPptx: f.design }));
vi.mock("./visuals", () => ({ DECK_IMAGES_PER_STEP: 3, prepareSlideVisual: f.visual, redrawPicture: async () => undefined, freeSlidePhoto: f.free, loadDeckImage: f.image }));
vi.mock("./notes", async original => ({ narrationFromNotes: (await original<typeof import("./notes")>()).narrationFromNotes, speakerNotes: f.notes }));
vi.mock("./convert", () => ({ renderDeckPdf: f.render }));
vi.mock("@/server/drive/google", async original => ({ ...await original<typeof import("@/server/drive/google")>(), downloadFile: f.source }));
vi.mock("@/server/drive/oauth", () => ({ getUserAccessToken: async () => "test" }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ storage: { getBucket: async () => ({ data: { public: false } }), from: () => ({ download: f.download, upload: f.upload }) } }) }));
vi.mock("@/server/ai/router", () => ({ callVisionStructured: f.vision }));
vi.mock("@/server/lessons/narration", () => ({ requestNarration: f.voice }));
vi.mock("@/server/audiobooks/storage", () => ({ audioExists: f.exists, saveAudioBytes: f.save }));
vi.mock("@/server/voice-settings", () => ({ defaultNarrationVoice: async () => "Xx7Usst6zGAQKLjgeyV7" }));
vi.mock("@/server/ai/providers/elevenlabs", () => ({ elevenLabsCharactersLeft: f.left }));
vi.mock("@/server/env", () => ({ getServerSecret: (name: string) => name === "ELEVENLABS_API_KEY" ? "key" : undefined }));
vi.mock("./video", () => ({ renderDeckVideoStep: f.video, cleanDeckVideoParts: f.cleanup, VideoToolMissing: class extends Error {} }));
import { registerDeckJobs } from "./workflow";

it("waits for a free slot without touching the lesson when two decks are already being worked on (D-174)", async () => {
  vi.resetAllMocks();
  registerDeckJobs();
  const handler = f.register.mock.calls[0]![1] as JobHandler;
  f.busy.mockResolvedValue(true);
  const outcome = await handler.run({ family_id: "family", id: "job", payload: { deckId: "b12f1a44-d392-4365-afed-95ea8d41b8ab" }, type: "presentation.prepare", attempts: 1, max_attempts: 2 }, { deadline: Date.now() + 120000 });
  expect(outcome).toEqual({ requeue: true, delaySeconds: 25 });
  expect(f.get).not.toHaveBeenCalled();
  expect(f.update).not.toHaveBeenCalled();
});

let deck: NarratedDeck, handler: JobHandler;
const job = { family_id: "family", id: "job", payload: { deckId: "b12f1a44-d392-4365-afed-95ea8d41b8ab" }, type: "presentation.prepare", attempts: 0, max_attempts: 2 };
const run = () => handler.run(job, { deadline: Date.now() + 120000 });
beforeEach(async () => {
  vi.resetAllMocks();
  registerDeckJobs();
  handler = f.register.mock.calls[0]![1];
  deck = { driveId: "original", subjectId: "subject", state: "processing", title: "test", revision: 0, slides: [], error: "", published: false, voice: "elevenlabs" };
  f.get.mockImplementation(() => deck);
  f.update.mockImplementation((_family, _id, prev, patch) => { deck = { ...prev, ...patch, revision: prev.revision + 1 }; return deck; });
  const pdf = await PDFDocument.create(); pdf.addPage(); pdf.addPage();
  const bytes = Buffer.from(await pdf.save());
  f.notes.mockReturnValue(["Нотатки до першого слайда", ""]);
  f.render.mockResolvedValue(bytes); f.upload.mockResolvedValue({ error: null }); f.download.mockResolvedValue({ data: new Blob([bytes]) });
  f.vision.mockResolvedValue({ result: { narration: "Текст лектора" } }); f.voice.mockResolvedValue({ audioBase64: "audio" });
  f.look.mockImplementation(async (_family, _id, _title, slide) => ({ ...slide, looked: true }));
  f.check.mockResolvedValue({ issues: [], pages: 2 });
});

describe("narrated teacher decks", () => {
  it("renders the original once and prepares an unpublished lesson with a recording for each slide", async () => {
    await run();
    expect(f.vision).not.toHaveBeenCalled();
    await run();
    const request = f.vision.mock.calls[0]![1];
    expect(JSON.parse(request.prompt).notes).toBe("Нотатки до першого слайда");
    expect((await PDFDocument.load(Buffer.from(request.documents[0].data, "base64"))).getPageCount()).toBe(1);
    await run(); await run(); await run();
    expect(deck.state).toBe("ready"); expect(deck.published).toBe(false);
    expect(deck.slides.every(slide => slide.ready)).toBe(true);
    expect(f.render).toHaveBeenCalledTimes(1);
    expect(f.vision).toHaveBeenCalledTimes(2);
    expect(f.save).toHaveBeenCalledTimes(2);
  });
  it("resumes a failed recording from its saved script and reuses a previously stored audio file", async () => {
    await run(); await run();
    f.voice.mockResolvedValueOnce(null);
    await expect(run()).rejects.toThrow("озвучити");
    expect(deck.slides[0]?.ready).toBe(false);
    f.exists.mockResolvedValueOnce(true);
    await run();
    expect(f.vision).toHaveBeenCalledTimes(1);
    expect(f.voice).toHaveBeenCalledTimes(1);
    expect(deck.slides[0]?.ready).toBe(true);
  });
  it("schedules a new server attempt after repeated speech failures and continues with the saved script", async () => {
    const { ProviderError } = await import("@/server/ai/types");
    await run(); await run();
    for (const seconds of [30, 60, 120]) {
      f.voice.mockRejectedValueOnce(new ProviderError("timeout", "openai", 504, true));
      await expect(run()).resolves.toEqual({ requeue: true, delaySeconds: seconds });
      expect(deck.state).toBe("processing");
      expect(deck.slides[0]?.narration).toBe("Текст лектора");
    }
    await run();
    expect(deck.slides[0]?.ready).toBe(true); expect(deck.retry).toBeNull();
    expect(f.vision).toHaveBeenCalledTimes(1);
  });
  it("voices a ready «ОЗВУЧКА:» script from the notes word for word, without the AI lecturer (D-201)", async () => {
    f.notes.mockReturnValue(["ОЗВУЧКА: Подивись на цю карту.", "Звичайна нотатка"]);
    await run();
    expect(deck.slides[0]?.narration).toBe("Подивись на цю карту.");
    expect(deck.slides[1]?.narration).toBe("");
    await run(); await run(); await run(); await run();
    expect(deck.state).toBe("ready");
    expect(f.vision).toHaveBeenCalledTimes(1);
    expect(JSON.parse(f.vision.mock.calls[0]![1].prompt).slide).toBe(2);
  });
  it("stops before narration when a converted slide is missing", async () => {
    f.notes.mockReturnValue(["only one"]);
    await expect(run()).rejects.toThrow("кількість слайдів");
    expect(f.upload).not.toHaveBeenCalled(); expect(f.vision).not.toHaveBeenCalled();
  });
});

it("creates a lesson deck in durable steps with a real picture per slide, then voices the authored notes", async () => {
  deck.generated = { href: "/literature-v3/lesson", wishes: "Порівняй традиції" };
  const slide = { heading: "Традиції", takeaway: "Приклад", caption: "Предмет", visualType: "illustration" as const, places: [], photoQuery: "", imagePrompt: "Greek olive terraces above the sea", narration: "Придивись до форми." };
  f.team.mockImplementationOnce(async (_family, _id, prev, generated) => {
    deck = { ...prev, generated: { ...generated, plan: { slides: [slide, { ...slide, imagePrompt: "" }] } }, revision: prev.revision + 1 };
    return { requeue: true };
  });
  f.visual.mockResolvedValueOnce({ kind: "ai", path: "deck-images/family/a.jpg", credit: "ШІ" }).mockResolvedValueOnce({ kind: "none" });
  f.image.mockResolvedValue(Buffer.from("jpeg"));
  f.design.mockResolvedValue(Buffer.from("presentation"));
  // ADR-052: the plan comes from the lesson team, one saved step at a time.
  await expect(run()).resolves.toEqual({ requeue: true });
  expect(f.team.mock.calls[0]![3]).toMatchObject({ href: "/literature-v3/lesson", wishes: "Порівняй традиції" });
  await run();
  expect(f.visual).toHaveBeenCalledTimes(2);
  expect(deck.generated.plan?.slides.map(s => s.visual?.kind)).toEqual(["ai", "none"]);
  // D-147: the narration of the slide with a picture is checked against that picture before the voice.
  f.look.mockImplementationOnce(async (_family, _id, _title, s) => ({ ...s, narration: "Придивись до терас.", looked: true }));
  await run();
  expect(f.look).toHaveBeenCalledTimes(1);
  expect(deck.generated.plan?.slides.map(s => s.looked)).toEqual([true, undefined]);
  await run();
  expect(f.image).toHaveBeenCalledWith("deck-images/family/a.jpg");
  expect(f.design.mock.calls[0]![2]).toEqual([Buffer.from("jpeg"), undefined]);
  expect(deck.generated).toMatchObject({ pptxReady: true, pptxBucket: "lesson-presentations" });
  // D-246: the rendered slides are checked once before the voice; the checked PDF is not rendered again.
  await run(); await run();
  expect(f.check).toHaveBeenCalledTimes(1);
  expect(deck.generated?.slideCheck).toEqual({ next: 2, pages: 2, issues: [], done: true });
  await run(); await run(); await run();
  expect(f.render).toHaveBeenCalledTimes(1);
  expect(deck).toMatchObject({ state: "ready", published: false });
  expect(f.source).not.toHaveBeenCalled();
  expect(f.vision).not.toHaveBeenCalled();
  expect(f.team).toHaveBeenCalledTimes(1);
  expect(f.author).not.toHaveBeenCalled();
  expect(f.design).toHaveBeenCalledTimes(1);
  expect(f.voice).toHaveBeenCalledTimes(2);
  expect(deck.slides[0]?.narration).toBe("Придивись до терас.");
});

it("chooses map, photo or scene once for a plan saved before ADR-051, keeping the text and narration", async () => {
  const old = { heading: "Де шукати Грецію", takeaway: "Балканський півострів і Крит", caption: "Схема", photoQuery: "", imagePrompt: "Greek landscape", narration: "Подивімося на карту.", drawing: [{ shape: "triangle" as const, x: 1, y: 1, width: 5, height: 5, color: "clay" as const }] };
  deck.generated = { href: "/l", wishes: "", plan: { slides: [old] } };
  const places = [{ name: "Афіни", lat: 37.98, lon: 23.73 }, { name: "Крит", lat: 35.24, lon: 24.9 }];
  f.author.mockResolvedValueOnce({ result: { visuals: [{ visualType: "map", places, map: { route: false, areas: [] }, sketch: { svg: "", labels: [] }, photoQuery: "", imagePrompt: "", diagram: { layout: "cards", items: [] }, caption: "Знайди Афіни і Крит." }] } });
  f.visual.mockResolvedValueOnce({ kind: "map", path: "m.jpg", labels: [] });
  await run();
  expect(f.author.mock.calls[0]![0].prompt).toContain("Балканський півострів і Крит");
  expect(f.author.mock.calls[0]![0].system).toContain("піраміди");
  expect(deck.generated.plan?.slides[0]).toMatchObject({ visualType: "map", places, caption: "Знайди Афіни і Крит.", narration: "Подивімося на карту." });
  await run();
  expect(f.visual.mock.calls[0]![3]).toMatchObject({ visualType: "map", places });
  expect(deck.generated.plan?.slides[0]?.visual).toEqual({ kind: "map", path: "m.jpg", labels: [] });
});

it("voices the whole lesson with OpenAI when ElevenLabs has too few characters left this month (D-148)", async () => {
  deck = { ...deck, voice: undefined, slides: [{ notes: "", narration: "Перший слайд уроку.", ready: false }, { notes: "", narration: "Другий слайд уроку.", ready: false }] };
  f.left.mockResolvedValue(10);
  await run();
  expect(deck.voice).toBe("openai");
  expect(f.voice).not.toHaveBeenCalled();
  await run(); await run();
  expect(f.voice.mock.calls.map(c => c[4].openaiOnly)).toEqual([true, true]);
  // The parent sees why the backup voice was used.
  expect(deck.voiceNote).toMatchObject({ left: 10, needed: expect.any(Number) });
  expect(deck.state).toBe("ready");
});

it("keeps ElevenLabs when its characters are enough or unknown", async () => {
  deck = { ...deck, voice: undefined, slides: [{ notes: "", narration: "Слайд.", ready: false }] };
  f.left.mockResolvedValue(null);
  await run(); await run();
  expect(deck.voice).toBe("elevenlabs");
  expect(f.voice.mock.calls[0]![4]).toEqual({ openaiOnly: false, voiceId: "Xx7Usst6zGAQKLjgeyV7" });
});

it("reflows a finished presentation without regenerating its script, pictures or audio", async () => {
  const slides = [{ notes: "", narration: "Перший", ready: true }, { notes: "", narration: "Другий", ready: true }];
  const planned = { heading: "Тема", takeaway: "Пояснення", caption: "", photoQuery: "", narration: "Перший", visualType: "illustration" as const, visual: { kind: "ai" as const, path: "image" } };
  deck = { ...deck, slides, published: true, generated: { href: "/lesson", wishes: "", layoutOnly: true, plan: { slides: [planned, planned] } } };
  await run();
  expect(deck.generated).toMatchObject({ layoutOnly: true, layoutChecked: true, pptxReady: true });
  await run(); await run(); await run();
  expect(deck).toMatchObject({ state: "ready", published: true, slides, video: { state: "pending" } });
  expect(deck.generated?.layoutOnly).toBeUndefined();
  for (const unused of [f.team, f.author, f.visual, f.look, f.vision, f.voice, f.save]) expect(unused).not.toHaveBeenCalled();
});

it("D-155: re-laying out an old deck without saved pictures fetches only free photos for them", async () => {
  const slides = [{ notes: "", narration: "Перший", ready: true }, { notes: "", narration: "Другий", ready: true }];
  const old = { heading: "Тема", takeaway: "Пояснення", caption: "", photoQuery: "clay tablet", narration: "Перший" };
  deck = { ...deck, slides, generated: { href: "/lesson", wishes: "", layoutOnly: true, plan: { slides: [old, { ...old, visual: { kind: "ai" as const, path: "image" } }] } } };
  f.free.mockResolvedValueOnce({ kind: "photo", path: "photo", credit: "Commons" });
  await run();
  expect(f.free).toHaveBeenCalledTimes(1);
  expect(deck.generated?.plan?.slides[0]?.visual).toEqual({ kind: "photo", path: "photo", credit: "Commons" });
  await run();
  expect(deck.generated).toMatchObject({ pptxReady: true });
  for (const unused of [f.team, f.author, f.visual, f.look, f.vision, f.voice]) expect(unused).not.toHaveBeenCalled();
});

it("restarts a legacy pending MP4 in bounded steps and uses the saved checkpoint", async () => {
  deck.state = "ready";
  deck.slides = Array.from({ length: 47 }, () => ({ notes: "", narration: "Готовий запис", ready: true }));
  deck.video = { state: "pending" };
  const next = () => handler.run(job, { deadline: Date.now() + 240000, targeted: true });
  expect(await run()).toEqual({ requeue: true, delaySeconds: 10 });
  expect(f.video).not.toHaveBeenCalled();
  expect(await next()).toEqual({ requeue: true, resetAttempts: true });
  const runId = deck.video.runId;
  expect(runId).toBeTruthy();
  f.video.mockResolvedValueOnce({ rendered: 3 }).mockResolvedValueOnce({ bytes: 120, paths: ["part"] });
  f.cleanup.mockResolvedValue(undefined);
  expect(await next()).toEqual({ requeue: true, resetAttempts: true });
  expect(deck.video).toMatchObject({ state: "pending", rendered: 3, runId });
  deck.video.rendered = 47;
  await next();
  expect(f.video.mock.calls.map(call => call[3])).toEqual([{ runId, rendered: 0 }, { runId, rendered: 47 }]);
  expect(deck.video).toMatchObject({ state: "ready", bytes: 120 });
  expect(f.cleanup).toHaveBeenCalledWith(["part"]);
  expect(f.voice).not.toHaveBeenCalled();
});

it("D-266: sends a slide whose drawing contradicts the voice back to the gate once, before the voice", async () => {
  const planned = { heading: "Порівняння", takeaway: "", caption: "", photoQuery: "", narration: "Мінус два правіше.", visualType: "none" as const, visual: { kind: "none" as const }, looked: true };
  const gate = { ...newGate("passed"), hash: "x", round: 2 };
  deck = { ...deck, slides: [], gate, generated: { href: "/lesson", wishes: "", pptxReady: true, slideCheck: { next: 0, pages: 2, issues: [] }, plan: { slides: [planned, { ...planned, narration: "Мінус три лівіше." }] } } };
  const wrong = { slide: 2, kind: "content" as const, problem: "«−3» не на місці", fix: "number_line" };
  f.check.mockResolvedValue({ issues: [wrong], pages: 2 });
  await run();
  expect(deck.gate).toMatchObject({ status: "fix", todo: [2], fixing: [{ slide: 2, severity: "critical", where: "screen" }] });
  expect(deck.generated).toMatchObject({ pptxReady: false, eyeRounds: 1, eyed: [expect.any(String)] });
  // The second look only leaves a small remark for the parent: the lesson never circles.
  deck = { ...deck, gate, generated: { ...deck.generated!, pptxReady: true, slideCheck: { next: 0, pages: 2, issues: [] } } };
  await run();
  expect(f.check.mock.calls.at(-1)!.slice(3)).toEqual([1, expect.anything(), 1]);
  expect(deck.gate).toMatchObject({ status: "passed", hash: "x" });
  expect(deck.gate!.rounds.at(-1)!.issues).toMatchObject([{ slide: 2, severity: "minor" }]);
  expect(deck.generated?.slideCheck).toMatchObject({ done: true });
});

it("D-246: shortens the on-screen text once when it does not fit, lays the slides out again and checks once more", async () => {
  const slides = [{ notes: "", narration: "Перший", ready: true }, { notes: "", narration: "Другий", ready: true }];
  const planned = { heading: "Дуже довга назва слайда", takeaway: "Пояснення", caption: "", photoQuery: "", narration: "Перший", visualType: "illustration" as const, visual: { kind: "ai" as const, path: "image" } };
  deck = { ...deck, slides, published: true, generated: { href: "/lesson", wishes: "", layoutOnly: true, plan: { slides: [planned, planned] } } };
  const overflow = { slide: 1, kind: "overflow" as const, problem: "Назва за краєм", fix: "Скоротити" };
  f.check.mockResolvedValueOnce({ issues: [overflow], pages: 2 }).mockResolvedValueOnce({ issues: [overflow], pages: 2 });
  f.fit.mockImplementation(async (_family, _id, plan) => ({ slides: [{ ...plan.slides[0], heading: "Коротка назва" }, plan.slides[1]] }));
  await run(); await run(); await run();
  expect(f.fit).toHaveBeenCalledTimes(1);
  expect(deck.generated).toMatchObject({ pptxReady: false, checkRound: 1 });
  expect(deck.generated?.plan?.slides[0]).toMatchObject({ heading: "Коротка назва", narration: "Перший" });
  await run(); await run(); await run();
  // The second check only records what is left: no second fix, no stop.
  expect(f.fit).toHaveBeenCalledTimes(1);
  expect(deck.generated?.slideCheck).toMatchObject({ done: true, issues: [overflow] });
  expect(deck.generated?.checkRound).toBeUndefined();
  await run();
  expect(deck).toMatchObject({ state: "ready", slides, video: { state: "pending" } });
  expect(f.design).toHaveBeenCalledTimes(2);
  expect(f.render).toHaveBeenCalledTimes(2);
  for (const unused of [f.team, f.voice, f.save]) expect(unused).not.toHaveBeenCalled();
});
