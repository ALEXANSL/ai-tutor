import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { slidePlanSchema, type LessonSlide } from "@/lib/lesson-slide-plan";
import { newGate, startFix, type GateIssue } from "@/lib/release-gate";

const f = vi.hoisted(() => ({ call: vi.fn(), update: vi.fn(), load: vi.fn(), remove: vi.fn(), save: vi.fn(), work: vi.fn(), keep: vi.fn(), get: vi.fn(), look: vi.fn(), run: vi.fn(), rows: vi.fn(), spent: vi.fn(), busy: vi.fn(), schedule: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("./store", () => ({ updateDeck: f.update, getDeck: f.get, DECK_TYPE: "presentation.deck" }));
vi.mock("./lesson-deck", () => ({ scheduleDeck: f.schedule }));
vi.mock("./backup", () => ({ loadDeckBackup: f.load, removeDeckBackup: f.remove, saveDeckBackup: f.save, loadDeckWork: f.work, saveDeckWork: f.keep, removeDeckWork: vi.fn() }));
vi.mock("./look", () => ({ lookAtSlide: f.look }));
vi.mock("./team", async original => ({ ...await original<typeof import("./team")>(), callDeckTeam: f.call }));
vi.mock("@/server/jobs/runner", () => ({ registerJobHandler: vi.fn(), runJobs: f.run }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => { const q: Record<string, unknown> = {}; for (const k of ["from", "select", "eq", "or", "order", "limit"]) q[k] = () => q; Object.defineProperty(q, "count", { get: () => f.busy() }); q.returns = async () => ({ data: f.rows(), error: null }); return q; } }));
vi.mock("@/server/youtube/quality", () => ({ checkLessonQuality: vi.fn() }));
vi.mock("@/server/quality/rules", () => ({ ownerRules: async () => "", qualitySettings: async () => ({ research: true, recheck: true, rules: "" }) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name_uk: "Історія" } }), gte: () => ({ limit: async () => ({ data: f.spent("whole") }), in: () => ({ limit: async () => ({ data: f.spent("checks") }) }) }) }) }) }) }));
import { applyEdits, asksForChart, codeIssues, finishGate, gateDue, picturesDue, reviewParts, runGateStep, slideKeys, withoutPicture, withoutWrongDecoration } from "./release-gate";
import { ProviderError } from "@/server/ai/types";
import { auditStep, drainAudits, repairStep, startRepair } from "./audit";

const good = { facts: 5, age: 5, safety: 5, clarity: 5, visuals: 5 };
const base = { takeaway: "Думка", caption: "Підпис", visualType: "illustration" as const, places: [], photoQuery: "", imagePrompt: "a castle", diagram: { layout: "cards" as const, items: [] } };
const slide = (narration: string, extra: Partial<LessonSlide> = {}): LessonSlide => ({ heading: "Замок", ...base, narration, ...extra });
const cover = slide("«Замки». Почнімо!", { cover: true, visualType: "none", visual: { kind: "none" }, imagePrompt: "" });
const outro = slide("До зустрічі!", { outro: true, visualType: "none", visual: { kind: "none" }, imagePrompt: "" });
const issue = (n: number, where: GateIssue["where"] = "narration", severity: GateIssue["severity"] = "critical"): GateIssue => ({ slide: n, severity, where, problem: `помилка ${n}`, fix: "виправ" });
const edited = (narration: string, extra = {}) => ({ heading: "Замок", ...base, narration, example: { kind: "none", language: "", source: "", highlight: [], showResult: false, result: "" }, ...extra });
const review = (issues: GateIssue[] = [], scores = good) => ({ result: { scores, summary: "Підсумок.", issues }, model: "openai/x" });

const checkedFacts = { confirmed: [], issues: [], done: true as const };
type Remark = { n: number; solved: boolean; left: string; fix: string };
const recheck = (remarks: Remark[] = [], newIssues: GateIssue[] = [], removeTogether: number[] = []) => ({ result: { remarks, newIssues, removeTogether, summary: "Перевірено." }, model: "openai/x" });
const sent = (n: number) => {
  const { prompt } = f.call.mock.calls[n]![4];
  return typeof prompt === "string" ? JSON.parse(prompt) : Object.assign({}, ...prompt.map((block: { text: string }) => JSON.parse(block.text)));
};

it("looks again at a picture slide whose layout may have moved, and leaves the rest alone", () => {
  const pictured = (text: string) => slide(text, { visual: { kind: "ai", path: `${text}.jpg` } });
  const before = slideKeys([cover, pictured("Мур"), pictured("Вежа"), outro]);
  const after = slideKeys([cover, slide("Мур", { visual: { kind: "none" } }), pictured("Вежа"), outro]);
  expect(after.map((key, i) => key === before[i])).toEqual([true, false, false, true]);
});

let deck: NarratedDeck;
const step = async () => { const result = await runGateStep("f", "d", deck); return result; };
beforeEach(() => {
  vi.resetAllMocks();
  deck = { title: "Замки", subjectId: "s", driveId: "", state: "processing", published: false, revision: 1, slides: [], error: "", gate: { ...newGate(), facts: checkedFacts },
    generated: { href: "", wishes: "", source: "Матеріал", plan: { slides: [cover, slide("Замок збудували в 1340 році."), slide("Другий слайд."), outro] } } };
  f.update.mockImplementation(async (_f, _i, prev, patch) => (deck = { ...prev, ...patch, revision: prev.revision + 1 }));
});

describe("release gate steps (D-265)", () => {
  it("checks once, fixes only slides with critical remarks, and reads only those again", async () => {
    f.call.mockResolvedValueOnce(review([issue(2), issue(3, "screen", "minor")]));
    await step();
    expect(deck.gate).toMatchObject({ status: "fix", round: 1, todo: [2] });
    f.call.mockResolvedValueOnce({ result: { slides: [edited("Замок збудували у 1381 році.")] }, model: "anthropic/x" });
    await step();
    expect(deck.generated!.plan!.slides[1]!.narration).toBe("Замок збудували у 1381 році.");
    expect(deck.gate).toMatchObject({ status: "check", scope: [2], tries: { 2: 1 } });
    expect(gateDue(deck)).toBe(true);
    // A remark about a slide nobody touched is not taken any more; the small one from the first reading stays for the parent.
    f.call.mockResolvedValueOnce(recheck([{ n: 1, solved: true, left: "", fix: "" }], [issue(3)]));
    await step();
    expect(sent(2)).toMatchObject({ slides: [{ slide: 2 }], remarks: [{ n: 1, slide: 2 }] });
    expect(deck.gate).toMatchObject({ status: "pictures", round: 2 });
    expect(deck.gate!.rounds.at(-1)!.issues).toMatchObject([{ slide: 3, severity: "minor" }]);
    expect(gateDue(deck)).toBe(false);
  });

  it("gives every statement a source before the reviewer reads the lesson", async () => {
    deck.gate = newGate();
    deck.generated!.source = "Замок збудували в 1340 році за наказом князя.";
    const claim = { n: 0, slide: 2, also: [], claim: "Замок збудували 1340 року", verdict: "true", source: "lesson", evidence: "Замок збудували в 1340 році", correct: "" };
    f.call.mockResolvedValueOnce({ result: { claims: [claim, { ...claim, slide: 3, claim: "У замку 200 веж", source: "none", verdict: "unknown", evidence: "" }] }, model: "x/x", sources: [] });
    expect(await step()).toEqual({ requeue: true });
    expect(deck.gate).toMatchObject({ status: "check", round: 0, facts: { confirmed: [{ slide: 2 }], open: [{ slide: 3 }] } });
    f.call.mockResolvedValueOnce({ result: { claims: [{ ...claim, n: 1, verdict: "unknown", source: "none", evidence: "" }] }, model: "x/x", sources: [] });
    await step();
    expect(sent(1)).toMatchObject({ stage: "second", claims: [{ n: 1, slide: 3 }] });
    // Not found at once: looked for once more, and only then it is a remark.
    expect(deck.gate!.facts).toMatchObject({ looks: 1, open: [{ slide: 3 }], issues: [] });
    f.call.mockResolvedValueOnce({ result: { claims: [] }, model: "x/x", sources: [] });
    await step();
    expect(deck.gate!.facts).toMatchObject({ done: true, issues: [{ slide: 3, severity: "critical" }] });
    f.call.mockResolvedValueOnce(review());
    await step();
    expect(sent(3).knownIssues).toHaveLength(1);
    expect(deck.gate).toMatchObject({ status: "fix", todo: [3] });
  });

  it("a remark the reviewer did not answer is not solved", async () => {
    deck.gate = { ...newGate(), round: 1, tries: { 2: 1 }, scope: [2], fixing: [issue(2)] };
    f.call.mockResolvedValueOnce(recheck([]));
    await step();
    expect(deck.gate).toMatchObject({ status: "fix", todo: [2], fixing: [{ slide: 2, problem: "помилка 2" }] });
  });

  it("after two fixes that did not help the slide leaves the lesson, and the lesson goes on", async () => {
    deck.generated!.plan!.slides = [cover, slide("Перший."), slide("Другий."), slide("Третій."), slide("Четвертий."), outro];
    f.call.mockResolvedValueOnce(review([issue(3)]));
    await step();
    for (const attempt of [1, 2]) {
      f.call.mockResolvedValueOnce({ result: { slides: [edited(`Другий, спроба ${attempt}.`)] }, model: "x/x" });
      await step();
      f.call.mockResolvedValueOnce(recheck([{ n: 1, solved: false, left: "досі хибно", fix: "інакше" }]));
      await step();
    }
    // The second fix is told so and made by the other company's model.
    expect(sent(3).secondAttempt).toEqual([3]);
    expect(f.call.mock.calls.map(c => c[3])).toEqual([false, false, false, true, false]);
    expect(sent(4).lastChance).toEqual([3]);
    expect(deck.generated!.plan!.slides.map(s => s.narration)).toEqual([cover.narration, "Перший.", "Третій.", "Четвертий.", outro.narration]);
    expect(deck).toMatchObject({ state: "processing", gate: { status: "pictures", round: 3, cut: [{ problem: "досі хибно" }] } });
    expect(deck.gate!.rounds.at(-1)!.issues).toEqual([]);
  });

  it("brings the ready lesson back with its own remarks when it would fall apart", async () => {
    const ready = { ...deck, state: "ready" as const, revision: 7, slides: [{ notes: "", narration: "Старий текст", ready: true }], gate: { ...newGate("audit"), rounds: [{ round: 1, stage: "text" as const, issues: [issue(2)], summary: "Старе", scores: good, model: "m", at: "t" }] } };
    f.load.mockResolvedValue(ready);
    deck.generated!.plan!.slides = [cover, ...[1, 2, 3].map(n => slide(`Слайд ${n}.`)), outro];
    deck.gate = { ...newGate(), round: 3, repair: true, tries: { 2: 2, 3: 2, 4: 2 }, scope: [2, 3, 4], fixing: [issue(2), issue(3), issue(4)] };
    f.call.mockResolvedValueOnce(recheck([1, 2, 3].map(n => ({ n, solved: false, left: "", fix: "" }))));
    await step();
    expect(deck).toMatchObject({ state: "ready", slides: ready.slides, gate: { status: "held" } });
    expect(deck.gate!.rounds.at(-1)!.summary).toBe("Старе");
  });

  it("fixes what a repair already knows first, then reads the long lesson whole once, in parts", async () => {
    expect(reviewParts(45).map(p => [p[0], p.at(-1)])).toEqual([[1, 15], [16, 30], [31, 45]]);
    expect(reviewParts(12)).toHaveLength(1);
    expect(reviewParts(60).flat()).toHaveLength(60);
    deck.generated!.plan!.slides = [cover, ...Array.from({ length: 18 }, (_, i) => slide(`Слайд ${i}.`)), outro];
    deck.gate = { ...newGate(), facts: checkedFacts, repair: true, fixing: [issue(4)] };
    await step();
    expect(f.call).not.toHaveBeenCalled();
    expect(deck.gate).toMatchObject({ status: "fix", round: 0, todo: [4] });
    f.call.mockResolvedValueOnce({ result: { slides: [edited("Виправлений слайд.")] }, model: "anthropic/x" });
    await step();
    expect(deck.generated!.plan!.slides[3]!.narration).toBe("Виправлений слайд.");
    expect(deck.gate).toMatchObject({ status: "check", round: 0 });
    expect([deck.gate!.scope, deck.gate!.fixing, deck.gate!.tries]).toEqual([undefined, undefined, undefined]);
    f.call.mockClear();
    f.call.mockResolvedValueOnce(review([issue(5), issue(15)])).mockResolvedValueOnce(review([issue(16), issue(6)], { ...good, age: 4 }));
    await step();
    expect([sent(0).onlySlides, sent(1).onlySlides]).toEqual([[1, 10], [11, 20]]);
    expect(sent(0)).toMatchObject({ fixedBefore: [{ slide: 4 }] });
    expect(deck.gate!.early).toBeUndefined();
    expect(deck.gate).toMatchObject({ status: "fix", todo: [5, 16], rounds: [{ deep: true, scores: { age: 4 } }] });
  });

  it("judges pictures by what the picture check saw, without another reading (D-268)", async () => {
    const picture = { visual: { kind: "ai" as const, path: "a.jpg" }, looked: true, seen: "Млин" };
    deck.generated!.plan!.slides = [cover, slide("Замок.", { ...picture, doubt: "Не видно: замок." }), slide("Друге.", { ...picture, seen: "Замок" }), outro];
    deck.gate = newGate("pictures");
    expect(picturesDue(deck)).toBe(true);
    await step();
    expect(f.call).not.toHaveBeenCalled();
    expect(deck.gate).toMatchObject({ status: "fix", pictureRounds: 1, todo: [2], fixing: [{ problem: expect.stringContaining("Не видно: замок") }] });
    expect(deck.generated!.plan!.slides[2]!.pictureOk).toBe(true);
    const plan = applyEdits(deck.generated!.plan!, [{ number: 2, slide: edited("Замок.", { imagePrompt: "a stone castle on a hill", mustShow: ["замок"] }) }], deck.generated!, "Замки");
    expect(plan.slides[1]).toMatchObject({ mustShow: ["замок"] });
    expect(plan.slides[1]!.visual).toBeUndefined();
    // The second picture is wrong too: it leaves the slide and nobody draws a third.
    deck.gate = { ...deck.gate!, status: "pictures" };
    await step();
    expect(f.call).not.toHaveBeenCalled();
    expect(deck.generated!.plan!.slides[1]).toMatchObject({ visualType: "none", visual: { kind: "none" }, pictureOff: true });
    f.call.mockResolvedValueOnce({ result: { slides: [edited("Замок без картинки.", { imagePrompt: "another castle" })] }, model: "x/x" });
    await step();
    expect(sent(0).picturesRemoved).toEqual([2]);
    expect(deck.generated!.plan!.slides[1]).toMatchObject({ narration: "Замок без картинки.", imagePrompt: "", visual: { kind: "none" }, pictureOff: true });
    expect(slidePlanSchema.safeParse(deck.generated!.plan).success).toBe(true);
    expect(withoutPicture(slide("x", { visualType: "diagram", visual: { kind: "diagram", path: "p.jpg" }, diagram: { layout: "cards", items: [{ title: "а", note: "" }, { title: "б", note: "" }] } }))).toMatchObject({ visualType: "diagram", visual: { kind: "diagram" } });
  });

  it("does not let an AI picture be called a photo when the real photo was not found (D-268)", async () => {
    deck.generated!.plan!.slides = [cover, slide("Подивись на фото: це Кам'янець.", { visualType: "photo", photoQuery: "Kamianets castle", visual: { kind: "ai", path: "a.jpg" }, looked: true, seen: "Фортеця", pictureOk: true }), outro];
    deck.gate = newGate("pictures");
    expect(picturesDue(deck)).toBe(true);
    await step();
    expect(f.call).not.toHaveBeenCalled();
    expect(deck.gate).toMatchObject({ status: "fix", todo: [2], fixing: [{ problem: expect.stringContaining("малюнок ШІ") }] });
  });

  it("sends back a slide whose photo or map was not found, without a paid call", async () => {
    deck.generated!.plan!.slides = [cover, slide("Ворота Іштар.", { visualType: "photo", photoQuery: "Ishtar Gate", visual: { kind: "none" } }), slide("Лише слова.", { visualType: "none", visual: { kind: "none" } }), outro];
    deck.gate = newGate("pictures");
    expect(picturesDue(deck)).toBe(true);
    await step();
    expect(f.call).not.toHaveBeenCalled();
    expect(deck.gate).toMatchObject({ status: "fix", todo: [2], fixing: [{ where: "picture", problem: expect.stringContaining("Ishtar Gate") }] });
  });

  it("keeps a picture nobody complained about and looks at it again when only the words change", () => {
    const plan = { slides: [cover, slide("Замок.", { visual: { kind: "ai", path: "a.jpg" }, looked: true, seen: "Замок", pictureOk: true }), outro] };
    const next = applyEdits(plan, [{ number: 2, slide: edited("Замок на горі.") }], {}, "Замки").slides[1]!;
    expect(next).toMatchObject({ visual: { path: "a.jpg" }, narration: "Замок на горі." });
    expect([next.pictureOk, next.looked, next.seen]).toEqual([undefined, undefined, undefined]);
  });

  it("never lets the editor rewrite the author's text", () => {
    const plan = { slides: [cover, slide("Текст озвучення: Був вечір. Падав сніг.", { reading: true }), outro] };
    expect(codeIssues(plan, {})).toMatchObject([{ slide: 2, severity: "critical" }]);
    expect(applyEdits(plan, [{ number: 2, slide: edited("Настав вечір.") }], {}, "т").slides[1]).toMatchObject({ narration: "Текст озвучення: Був вечір. Падав сніг.", reading: true });
    expect(applyEdits(plan, [{ number: 2, slide: edited("Був вечір. Падав сніг.") }], {}, "т").slides[1]!.narration).toBe("Був вечір. Падав сніг.");
  });

  it("reviews a maths slide with its board and drawing", async () => {
    deck.generated!.plan!.slides[1] = slide("Діаметр.", { board: [{ note: "Відповідь:", tex: "d = 10" }], sketch: { svg: "<circle r=\"5\"/>", labels: [{ text: "O", x: 1, y: 1 }] } });
    f.call.mockResolvedValueOnce(review());
    await step();
    expect(JSON.parse(f.call.mock.calls[0]![4].prompt).slides[1]).toMatchObject({ board: [{ tex: "d = 10" }], drawing: { svg: "<circle r=\"5\"/>", labels: [{ text: "O", x: 1, y: 1 }] } });
  });

  it("D-266: does not hand the reviewer's or editor's part to the other company when an account is empty", async () => {
    f.call.mockRejectedValueOnce(new ProviderError("no money", "anthropic", 400, false, "quota"));
    await expect(step()).rejects.toThrow("no money");
    expect(deck.gate!.fallback).toBeUndefined();
    f.call.mockRejectedValueOnce(new ProviderError("bad request", "anthropic", 400, false));
    await step();
    expect(deck.gate!.fallback).toEqual(["review"]);
  });

  it("D-266: a lesson that has cost too much is not rewritten again: the wrong slide leaves it", async () => {
    const slides = Array.from({ length: 10 }, (_, i) => slide(`Слайд ${i}.`));
    deck.generated!.plan = { slides: [cover, ...slides, outro] };
    deck.gate = { ...startFix({ ...newGate(), facts: checkedFacts, since: "2026-12-30T00:00:00Z", round: 1 }, [issue(3)]), status: "check", scope: [3], fixing: [issue(3)], tries: { 3: 1 } };
    f.spent.mockReturnValue([{ cost_usd: "2.5" }, { cost_usd: 0.6 }]);
    f.call.mockResolvedValueOnce(recheck([{ n: 1, solved: false, left: "досі хибно", fix: "інакше" }]));
    await step();
    expect(deck.gate).toMatchObject({ status: "pictures" });
    expect(deck.gate!.cut).toHaveLength(1);
    expect(deck.generated!.plan!.slides).toHaveLength(11);
  });

  it("D-267: a new lesson is read once with the web, corrected once, and above its limit the wrong slide leaves it", async () => {
    deck.generated!.plan = { slides: [cover, ...Array.from({ length: 10 }, (_, i) => slide(`Слайд ${i}.`)), outro] };
    deck.generated!.team = { single: true, since: "2027-01-01T00:00:00Z" };
    deck.gate = newGate();
    f.spent.mockImplementation((what: string) => [{ cost_usd: what === "whole" ? 2.4 : 0.2 }]);
    f.call.mockResolvedValueOnce(review([issue(3)]));
    await step();
    // No separate fact step, and the remark is corrected although the limit is reached.
    expect(f.call).toHaveBeenCalledTimes(1);
    expect(f.call.mock.calls[0]![5]).toBeGreaterThan(0);
    expect(deck.gate).toMatchObject({ status: "fix", round: 1, todo: [3] });
    f.call.mockResolvedValueOnce({ result: { slides: [edited("Виправлено.")] }, model: "anthropic/x" });
    await step();
    f.call.mockResolvedValueOnce(recheck([{ n: 1, solved: false, left: "досі хибно", fix: "інакше" }]));
    await step();
    expect(f.call).toHaveBeenCalledTimes(3);
    expect(deck.gate).toMatchObject({ status: "pictures" });
    expect(deck.gate!.cut).toHaveLength(1);
  });

  it("D-266: the limit reached halfway through the fixes stops the editor too", async () => {
    deck.generated!.plan = { slides: [cover, ...Array.from({ length: 10 }, (_, i) => slide(`Слайд ${i}.`)), outro] };
    deck.gate = startFix({ ...newGate(), facts: checkedFacts, since: "2026-12-30T00:00:00Z", round: 1 }, [issue(3), issue(5)]);
    f.spent.mockReturnValue([{ cost_usd: 3.2 }]);
    await step();
    expect(f.call).not.toHaveBeenCalled();
    expect(deck.gate).toMatchObject({ status: "check", scope: [3, 5] });
  });

  it("D-266: a wrong decoration beside a scheme leaves at once", () => {
    const scheme = slide("Три кроки.", { visualType: "diagram", diagram: { layout: "steps", items: [{ title: "Крок", note: "" }, { title: "Два", note: "" }] }, visual: { kind: "diagram", path: "p", credit: "ШІ" }, looked: true, seen: "Вовк", doubt: "не про це" });
    expect(withoutWrongDecoration(scheme)).toMatchObject({ visual: { kind: "diagram" }, looked: true, imagePrompt: "", diagram: scheme.diagram });
    expect(withoutWrongDecoration(scheme).visual).not.toHaveProperty("path");
    expect(withoutWrongDecoration({ ...scheme, doubt: undefined }).visual?.path).toBe("p");
    const photo = slide("Дуб.", { visual: { kind: "photo", path: "p" }, doubt: "не дуб" });
    expect(withoutWrongDecoration(photo)).toBe(photo);
  });

  it("D-266: names a drawing that disagrees with its numbers", () => {
    const wrong = slide("Пряма.", { visualType: "none", sketch: { svg: '<line x1="50" y1="300" x2="750" y2="300" stroke="#222"/>', labels: [{ text: "−2", x: 100, y: 340 }, { text: "−1", x: 250, y: 340 }, { text: "0", x: 400, y: 340 }, { text: "3", x: 550, y: 340 }] } });
    expect(codeIssues({ slides: [slide("Перший."), wrong] }, {})).toMatchObject([{ slide: 2, severity: "critical", where: "screen" }]);
  });

  it("a news issue skips the lesson check, its own fact check decides", async () => {
    deck.generated!.course = { audience: "adult", news: { issueId: "i" } };
    await step();
    expect(f.call).not.toHaveBeenCalled();
    expect(deck.gate!.status).toBe("pictures");
  });
});

describe("ready lessons (D-265)", () => {
  const ready = () => { deck = { ...deck, state: "ready", gate: undefined, slides: deck.generated!.plan!.slides.map(s => ({ notes: "", narration: s.narration, ready: true })) }; };
  it("a check changes nothing but the remarks, and is paid once", async () => {
    ready();
    const before = deck.slides;
    f.call.mockResolvedValue(review([issue(2)]));
    expect(await auditStep("f", "d", deck)).toEqual({ done: true });
    expect(deck).toMatchObject({ state: "ready", gate: { status: "audit" } });
    expect(deck.slides).toBe(before);
    await auditStep("f", "d", deck);
    expect(f.call).toHaveBeenCalledTimes(1);
  });
  it("a repair starts from the chosen remarks and gives the lesson back untouched when nothing changed", async () => {
    ready();
    f.call.mockResolvedValue(review([issue(2), issue(3, "screen", "minor")]));
    await auditStep("f", "d", deck);
    // A lesson whose facts were never checked is read again first; a checked one goes straight to the editor.
    const unchecked = deck;
    await startRepair("f", "d", deck, [issue(2)]);
    expect(deck.gate).toMatchObject({ status: "check", repair: true, fixing: [{ slide: 2 }] });
    deck = { ...unchecked, gate: { ...unchecked.gate!, facts: checkedFacts } };
    const original = deck;
    await startRepair("f", "d", deck, [issue(2)]);
    expect(f.save).toHaveBeenCalled();
    expect(deck).toMatchObject({ state: "processing", slides: [], gate: { status: "fix", repair: true, todo: [2] } });
    f.load.mockResolvedValue(original);
    deck = { ...deck, gate: { ...deck.gate!, status: "pictures" } };
    expect(await finishGate("f", "d", deck)).toBeUndefined();
    expect(deck).toMatchObject({ state: "ready", slides: original.slides, gate: { status: "passed" } });
  });
  it("keeps the corrected slides of a repair stopped by its limit, and the next repair goes on from them", async () => {
    ready();
    f.call.mockResolvedValue(review([issue(2)]));
    await auditStep("f", "d", deck);
    const original = deck;
    await startRepair("f", "d", deck, [issue(2)]);
    f.load.mockResolvedValue(original);
    const slides = deck.generated!.plan!.slides.map((old, i) => i === 1 ? { ...old, narration: "Виправлено." } : old);
    f.spent.mockReturnValue([{ cost_usd: 3.5 }]);
    deck = { ...deck, generated: { ...deck.generated!, plan: { slides } }, gate: { ...deck.gate!, facts: checkedFacts, since: "2027-01-01T00:00:00Z", round: 1, scope: [2, 3], fixing: [issue(2), issue(3)], tries: {} } };
    f.call.mockResolvedValueOnce(recheck([{ n: 1, solved: true, left: "", fix: "" }, { n: 2, solved: false, left: "досі хибно", fix: "інакше" }]));
    deck.gate!.cut = [{ heading: "a", problem: "b" }, { heading: "c", problem: "d" }];
    await step();
    expect(deck).toMatchObject({ state: "ready", slides: original.slides });
    const kept = f.keep.mock.calls[0]![2];
    expect(kept).toMatchObject({ slides: [{}, { narration: "Виправлено." }, {}, {}], issues: [{ slide: 3 }] });
    f.work.mockResolvedValue(kept);
    await startRepair("f", "d", deck, [issue(2)]);
    expect(deck.generated!.plan!.slides[1]!.narration).toBe("Виправлено.");
    expect(deck.gate).toMatchObject({ status: "check", repair: true, fixing: [{ slide: 3 }] });
  });
  it("never releases a repair whose limit ran out before the lesson was read whole", async () => {
    ready();
    const original = deck;
    await startRepair("f", "d", deck, [issue(2), issue(3)]);
    f.load.mockResolvedValue(original);
    f.spent.mockReturnValue([{ cost_usd: 3.5 }]);
    const slides = deck.generated!.plan!.slides.map((old, i) => i === 1 ? { ...old, narration: "Виправлено." } : old);
    const half = { ...deck, generated: { ...deck.generated!, plan: { slides } } };
    deck = { ...half, gate: { ...newGate("fix"), repair: true, untouched: deck.gate!.untouched, since: "t", early: [issue(2), issue(3)], fixing: [issue(2), issue(3)], todo: [3] } };
    await step();
    expect(f.call).not.toHaveBeenCalled();
    expect(deck).toMatchObject({ state: "ready", slides: original.slides, gate: { status: "held" } });
    expect(f.keep.mock.calls[0]![2].issues).toMatchObject([{ slide: 3 }]);
    // Everything known is fixed, but no fact was checked: held too, and the next repair starts with the reading.
    deck = { ...half, gate: { ...newGate(), repair: true, untouched: half.gate!.untouched, since: "t", early: [issue(2)] } };
    await step();
    expect(deck.gate!.status).toBe("held");
    const kept = f.keep.mock.calls[1]![2];
    expect(kept.issues).toEqual([]);
    f.work.mockResolvedValue(kept);
    await startRepair("f", "d", deck, [issue(2)]);
    expect(deck.gate!.fixing).toBeUndefined();
  });
  it("an approved batch repairs a few lessons at a time and only those with critical remarks", async () => {
    ready();
    f.call.mockResolvedValue(review([issue(2), issue(3, "screen", "minor")]));
    await auditStep("f", "d", deck);
    f.busy.mockReturnValue(3);
    expect(await repairStep("f", "d", deck)).toBe("wait");
    expect(deck.state).toBe("ready");
    f.busy.mockReturnValue(2);
    expect(await repairStep("f", "d", { ...deck, slides: deck.slides.map(s => ({ ...s, narration: `${s.narration} Нове.` })) })).toBe("nothing");
    expect(await repairStep("f", "d", deck)).toBe("started");
    expect(deck).toMatchObject({ state: "processing", gate: { repair: true, fixing: [{ slide: 2 }] } });
    expect(f.schedule).toHaveBeenCalledWith("f", "d");
    expect(await repairStep("f", "d", deck)).toBe("nothing");
    ready();
    f.call.mockResolvedValue(review([issue(3, "screen", "minor")]));
    await auditStep("f", "d", deck);
    expect(await repairStep("f", "d", deck)).toBe("nothing");
  });
  it("repairs queued together never take more places than there are", async () => {
    ready();
    f.call.mockResolvedValue(review([issue(2)]));
    await auditStep("f", "d", deck);
    const original = deck;
    let started = 0;
    f.busy.mockImplementation(() => started);
    f.save.mockRejectedValueOnce(new Error("storage"));
    f.update.mockImplementation(async (_f, _i, prev, patch) => { await new Promise(r => setTimeout(r, 2)); started++; return { ...prev, ...patch }; });
    const results = await Promise.allSettled([1, 2, 3, 4, 5, 6].map(n => repairStep("f", `d${n}`, original)));
    expect(results.map(r => r.status === "fulfilled" ? r.value : "failed")).toEqual(["failed", "started", "started", "started", "wait", "wait"]);
  });
  it("starts over only the slides with small remarks when no critical one is left", () => {
    expect(startFix(newGate(), [issue(3, "screen", "minor")]).todo).toEqual([3]);
  });
  it("queued checks run one job each, and none starts without enough time", async () => {
    f.rows.mockReturnValue([1, 2, 3, 4, 5, 6].map(n => ({ id: `j${n}`, family_id: "f", dedupe_key: `k${n}` })));
    f.run.mockResolvedValue({ processed: 2 });
    expect(await drainAudits(Date.now() + 100_000)).toBe(0);
    expect(await drainAudits(Date.now() + 285_000)).toBe(12);
    expect(new Set(f.run.mock.calls.map(c => c[0].target.dedupeKey)).size).toBe(6);
  });
});

describe("exact visuals (D-265)", () => {
  it("does not let the image model draw charts, tables and maps", () => {
    expect(asksForChart("A colourful bar chart with twelve columns")).toBe(true);
    expect(asksForChart("Map of the ancient world on parchment")).toBe(true);
    expect(asksForChart("A rain gauge on green grass, no charts, no numbers")).toBe(false);
    const plan = { slides: [cover, slide("Слово.", { imagePrompt: "a bar graph of rain" }), slide("Слово.", { imagePrompt: "a bar graph of rain", visual: { kind: "ai", path: "p" } }), outro] };
    expect(codeIssues(plan, {})).toMatchObject([{ slide: 2, where: "picture", severity: "critical" }]);
  });
  it("looks for the real photo again while an AI picture stands in for it, and keeps a found one", () => {
    const photo = { visualType: "photo" as const, photoQuery: "Ishtar Gate", imagePrompt: "gate" };
    const plan = (kind: "ai" | "photo") => ({ slides: [cover, slide("Старе.", { ...photo, visual: { kind, path: "p" } }), outro] });
    const next = edited("Нове.", photo);
    expect(applyEdits(plan("ai"), [{ number: 2, slide: next }], {}, "Замки").slides[1]!.visual).toBeUndefined();
    expect(applyEdits(plan("photo"), [{ number: 2, slide: next }], {}, "Замки").slides[1]!.visual).toMatchObject({ kind: "photo" });
  });
  it("keeps an exact drawing with labels in a lesson of any subject", () => {
    const sketch = { svg: '<circle cx="400" cy="300" r="200"/>', labels: [{ text: "Ядро", x: 400, y: 300 }] };
    const after = applyEdits({ slides: [cover, slide("Старе."), outro] }, [{ number: 2, slide: edited("Нове.", { sketch }) }], {}, "Замки").slides[1]!;
    expect(after).toMatchObject({ sketch, visualType: "none", imagePrompt: "" });
  });
});
