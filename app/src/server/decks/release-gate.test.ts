import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { slidePlanSchema, type LessonSlide } from "@/lib/lesson-slide-plan";
import { GATE_MAX_ROUNDS, newGate, startFix, type GateIssue } from "@/lib/release-gate";

const f = vi.hoisted(() => ({ call: vi.fn(), update: vi.fn(), load: vi.fn(), remove: vi.fn(), save: vi.fn(), get: vi.fn(), look: vi.fn(), run: vi.fn(), rows: vi.fn(), busy: vi.fn(), schedule: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("./store", () => ({ updateDeck: f.update, getDeck: f.get, DECK_TYPE: "presentation.deck" }));
vi.mock("./lesson-deck", () => ({ scheduleDeck: f.schedule }));
vi.mock("./backup", () => ({ loadDeckBackup: f.load, removeDeckBackup: f.remove, saveDeckBackup: f.save }));
vi.mock("./look", () => ({ lookAtSlide: f.look }));
vi.mock("./team", async original => ({ ...await original<typeof import("./team")>(), callDeckTeam: f.call }));
vi.mock("@/server/jobs/runner", () => ({ registerJobHandler: vi.fn(), runJobs: f.run }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => { const q: Record<string, unknown> = {}; for (const k of ["from", "select", "eq", "or", "order", "limit"]) q[k] = () => q; Object.defineProperty(q, "count", { get: () => f.busy() }); q.returns = async () => ({ data: f.rows(), error: null }); return q; } }));
vi.mock("@/server/youtube/quality", () => ({ checkLessonQuality: vi.fn() }));
vi.mock("@/server/quality/rules", () => ({ ownerRules: async () => "", qualitySettings: async () => ({ research: true, recheck: true, rules: "" }) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name_uk: "Історія" } }) }) }) }) }));
import { applyEdits, codeIssues, finishGate, gateDue, picturesDue, runGateStep } from "./release-gate";
import { auditStep, drainAudits, repairStep, startRepair } from "./audit";

const good = { facts: 5, age: 5, safety: 5, clarity: 5, visuals: 5 };
const base = { takeaway: "Думка", caption: "Підпис", visualType: "illustration" as const, places: [], photoQuery: "", imagePrompt: "a castle", diagram: { layout: "cards" as const, items: [] } };
const slide = (narration: string, extra: Partial<LessonSlide> = {}): LessonSlide => ({ heading: "Замок", ...base, narration, ...extra });
const cover = slide("«Замки». Почнімо!", { cover: true, visualType: "none", visual: { kind: "none" }, imagePrompt: "" });
const outro = slide("До зустрічі!", { outro: true, visualType: "none", visual: { kind: "none" }, imagePrompt: "" });
const issue = (n: number, where: GateIssue["where"] = "narration", severity: GateIssue["severity"] = "critical"): GateIssue => ({ slide: n, severity, where, problem: `помилка ${n}`, fix: "виправ" });
const edited = (narration: string, extra = {}) => ({ heading: "Замок", ...base, narration, example: { kind: "none", language: "", source: "", highlight: [], showResult: false, result: "" }, ...extra });
const review = (issues: GateIssue[] = [], scores = good) => ({ result: { scores, summary: "Підсумок.", issues }, model: "openai/x" });

let deck: NarratedDeck;
const step = async () => { const result = await runGateStep("f", "d", deck); return result; };
beforeEach(() => {
  vi.resetAllMocks();
  deck = { title: "Замки", subjectId: "s", driveId: "", state: "processing", published: false, revision: 1, slides: [], error: "", gate: newGate(),
    generated: { href: "", wishes: "", source: "Матеріал", plan: { slides: [cover, slide("Замок збудували в 1340 році."), slide("Другий слайд."), outro] } } };
  f.update.mockImplementation(async (_f, _i, prev, patch) => (deck = { ...prev, ...patch, revision: prev.revision + 1 }));
});

describe("release gate steps (D-265)", () => {
  it("checks, fixes only the named slide, checks again and lets the pictures start", async () => {
    f.call.mockResolvedValueOnce(review([issue(2), issue(3, "screen", "minor")]));
    await step();
    expect(deck.gate).toMatchObject({ status: "fix", round: 1, todo: [2, 3] });
    f.call.mockResolvedValueOnce({ result: { slides: [edited("Замок збудували у 1381 році."), edited("Другий слайд.")] }, model: "anthropic/x" });
    await step();
    expect(deck.generated!.plan!.slides[1]!.narration).toBe("Замок збудували у 1381 році.");
    expect(gateDue(deck)).toBe(true);
    f.call.mockResolvedValueOnce(review());
    await step();
    expect(JSON.parse(f.call.mock.calls[2]![4].prompt).previousIssues).toHaveLength(2);
    expect(deck.gate).toMatchObject({ status: "pictures", round: 2 });
    expect(gateDue(deck)).toBe(false);
  });

  it("does not stop at the second failed check, only at the money guard, and then releases nothing", async () => {
    deck.gate = { ...newGate(), round: 5 };
    f.call.mockResolvedValueOnce(review([issue(2)]));
    await step();
    expect(deck.gate!.status).toBe("fix");
    deck.gate = { ...newGate(), round: GATE_MAX_ROUNDS - 1 };
    f.call.mockResolvedValueOnce(review([issue(2)]));
    expect(await step()).toBeUndefined();
    expect(deck).toMatchObject({ state: "error", slides: [], gate: { status: "held" } });
  });

  it("brings the ready lesson back when its repair cannot be finished", async () => {
    const ready = { ...deck, state: "ready" as const, revision: 7, slides: [{ notes: "", narration: "Старий текст", ready: true }] };
    f.load.mockResolvedValue(ready);
    deck.gate = { ...newGate(), round: GATE_MAX_ROUNDS - 1, repair: true };
    f.call.mockResolvedValueOnce(review([issue(2)]));
    await step();
    expect(deck).toMatchObject({ state: "ready", slides: ready.slides, gate: { status: "held" } });
  });

  it("sends a wrong finished picture back, keeps the good one, and takes a hopeless one off the slide", async () => {
    const picture = { visual: { kind: "ai" as const, path: "a.jpg" }, looked: true, seen: "Млин" };
    deck.generated!.plan!.slides = [cover, slide("Замок.", picture), slide("Друге.", { ...picture, seen: "Замок" }), outro];
    deck.gate = newGate("pictures");
    expect(picturesDue(deck)).toBe(true);
    f.call.mockResolvedValueOnce(review([issue(2, "picture")]));
    await step();
    expect(deck.gate).toMatchObject({ status: "fix", pictureRounds: 1, todo: [2] });
    expect(deck.generated!.plan!.slides[2]!.pictureOk).toBe(true);
    const plan = applyEdits(deck.generated!.plan!, [{ number: 2, slide: edited("Замок.", { imagePrompt: "a stone castle on a hill" }) }], [issue(2, "picture")], deck.generated!, "Замки");
    expect(plan.slides[1]!.visual).toBeUndefined();
    const removed = applyEdits(deck.generated!.plan!, [{ number: 2, slide: edited("Замок.") }], [issue(2, "picture")], deck.generated!, "Замки", true);
    expect(removed.slides[1]).toMatchObject({ visualType: "none", visual: { kind: "none" }, pictureOff: true });
    expect(slidePlanSchema.safeParse(removed).success).toBe(true);
  });

  it("keeps a picture nobody complained about when only the words change", () => {
    const plan = { slides: [cover, slide("Замок.", { visual: { kind: "ai", path: "a.jpg" }, looked: true, seen: "Замок", pictureOk: true }), outro] };
    const next = applyEdits(plan, [{ number: 2, slide: edited("Замок на горі.") }], [issue(2)], {}, "Замки").slides[1]!;
    expect(next).toMatchObject({ visual: { path: "a.jpg" }, seen: "Замок", narration: "Замок на горі." });
    expect(next.pictureOk).toBeUndefined();
  });

  it("never lets the editor rewrite the author's text", () => {
    const plan = { slides: [cover, slide("Текст озвучення: Був вечір. Падав сніг.", { reading: true }), outro] };
    expect(codeIssues(plan, {})).toMatchObject([{ slide: 2, severity: "critical" }]);
    expect(applyEdits(plan, [{ number: 2, slide: edited("Настав вечір.") }], [], {}, "т").slides[1]).toMatchObject({ narration: "Текст озвучення: Був вечір. Падав сніг.", reading: true });
    expect(applyEdits(plan, [{ number: 2, slide: edited("Був вечір. Падав сніг.") }], [], {}, "т").slides[1]!.narration).toBe("Був вечір. Падав сніг.");
  });

  it("reviews a maths slide with its board and drawing", async () => {
    deck.generated!.plan!.slides[1] = slide("Діаметр.", { board: [{ note: "Відповідь:", tex: "d = 10" }], sketch: { svg: "<circle r=\"5\"/>", labels: [{ text: "O", x: 1, y: 1 }] } });
    f.call.mockResolvedValueOnce(review());
    await step();
    expect(JSON.parse(f.call.mock.calls[0]![4].prompt).slides[1]).toMatchObject({ board: [{ tex: "d = 10" }], drawing: { labels: ["O"] } });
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
    const original = deck;
    await startRepair("f", "d", deck, [issue(2)]);
    expect(f.save).toHaveBeenCalled();
    expect(deck).toMatchObject({ state: "processing", slides: [], gate: { status: "fix", repair: true, todo: [2] } });
    f.load.mockResolvedValue(original);
    deck = { ...deck, gate: { ...deck.gate!, status: "pictures" } };
    expect(await finishGate("f", "d", deck)).toBeUndefined();
    expect(deck).toMatchObject({ state: "ready", slides: original.slides, gate: { status: "passed" } });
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
    expect(deck).toMatchObject({ state: "processing", gate: { repair: true, todo: [2] } });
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
