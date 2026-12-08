import { describe, expect, it } from "vitest";
import { sceneBudget, scenarioBriefSchema, ageOf, formatOf, lengthTarget, minutesOf, bulkEstimateUsd, cleanVideoUrl, formatWait, isConsistent, narrationOnly, pictoryScript, scenarioRequestSchema, scenarioWorkActive, scenarioWorkSecondsLeft, seasonDigest, styleSample, type ScenarioEpisode, type ScenarioWork } from "./scenario-studio";

const episode: ScenarioEpisode = { title: "Яйце", logline: "Малюк вилуплюється", script: { model: "m", at: "t", scenes: [
  { title: "Гніздо", narration: "Тихо в гнізді.", visualPrompt: "A nest of eggs at dawn" },
  { title: "Тріщина", narration: "Шкаралупа тріснула!", visualPrompt: "An egg cracks" },
] } };

describe("scenario studio (D-169)", () => {
  it("builds a Pictory script with the series look and the no-text rule in every scene", () => {
    const text = pictoryScript({ request: { title: "Динозаврики", idea: "і", kind: "cartoon", audience: "kids", episodes: 3, minutes: 3, sourceText: "" }, look: "Little green triceratops Tri" }, episode, 0);
    expect(text).toContain("Динозаврики — серія 1: Яйце");
    expect(text.match(/Series look: Little green triceratops Tri/g)).toHaveLength(2);
    expect(text.match(/NO TEXT IN THE VISUAL/g)).toHaveLength(2);
    expect(text).toContain("мультфільм");
  });
  it("narration is the spoken text only", () => {
    expect(narrationOnly(episode)).toBe("Тихо в гнізді.\n\nШкаралупа тріснула!");
  });
  it("accepts only https links", () => {
    expect(cleanVideoUrl("https://app.pictory.ai/share/abc")).toBe("https://app.pictory.ai/share/abc");
    expect(cleanVideoUrl("javascript:alert(1)")).toBeNull();
    expect(cleanVideoUrl("http://x.y")).toBeNull();
    expect(cleanVideoUrl("")).toBeNull();
  });
  it("needs a title and an idea", () => {
    expect(scenarioRequestSchema.safeParse({ title: "", idea: "x", kind: "explainer", audience: "kids", episodes: 3, minutes: 3, sourceText: "" }).success).toBe(false);
  });
  it("keeps the parent's wishes and accepts series saved without them", () => {
    const base = { title: "Т", idea: "І", kind: "cartoon", audience: "kids", episodes: 3, minutes: 3, sourceText: "" };
    expect(scenarioRequestSchema.parse({ ...base, notes: " Без страшних сцен " }).notes).toBe("Без страшних сцен");
    expect(scenarioRequestSchema.safeParse(base).success).toBe(true);
  });
  it("same style is on by default for cartoons only and can be switched", () => {
    expect(isConsistent({ kind: "cartoon" })).toBe(true);
    expect(isConsistent({ kind: "explainer" })).toBe(false);
    expect(isConsistent({ kind: "cartoon", consistent: false })).toBe(false);
    expect(isConsistent({ kind: "explainer", consistent: true })).toBe(true);
  });
  it("without the same style the series look is not added to the scenes", () => {
    const text = pictoryScript({ request: { title: "Д", idea: "і", kind: "cartoon", audience: "kids", episodes: 3, minutes: 3, sourceText: "", consistent: false }, look: "Little green triceratops Tri" }, episode, 0);
    expect(text).not.toContain("Series look");
    expect(text.match(/NO TEXT IN THE VISUAL/g)).toHaveLength(2);
  });
  it("shows the bulk total and a time estimate", () => {
    expect(bulkEstimateUsd(7)).toBe(0.56);
    const work: ScenarioWork = { plan: false, pending: [1, 2, 3, 4, 5, 6, 7], total: 8, done: 1, failed: [], startedAt: "t", beatAt: "t" };
    expect(scenarioWorkActive(work)).toBe(true);
    expect(scenarioWorkSecondsLeft(work)).toBe(300);
    expect(formatWait(100)).toBe("близько 2 хв");
    expect(formatWait(40)).toBe("близько хвилини");
    expect(scenarioWorkActive({ ...work, pending: [] })).toBe(false);
  });
  it("takes a style sample from a written episode that is not being rewritten", () => {
    const empty: ScenarioEpisode = { title: "x", logline: "y" };
    expect(styleSample({ episodes: [empty, episode] })).toContain("Тихо в гнізді.");
    expect(styleSample({ episodes: [empty, episode] }, [1])).toBeNull();
  });
  it("a series can continue earlier ones (seasons)", () => {
    const base = { title: "Т", idea: "І", kind: "cartoon", audience: "kids", episodes: 3, minutes: 3, sourceText: "" };
    const id = "0b6f4f4e-6a44-4b8f-9d0e-2d1b9c3a7e11";
    expect(scenarioRequestSchema.parse({ ...base, continues: [id] }).continues).toEqual([id]);
    expect(scenarioRequestSchema.safeParse({ ...base, continues: ["not-an-id"] }).success).toBe(false);
    const digest = seasonDigest({ request: { ...base, kind: "cartoon", audience: "kids" }, look: "Tri", style: "Оповідач-бабуся", episodes: [episode] });
    expect(digest.episodes).toEqual(["1. Яйце — Малюк вилуплюється"]);
    expect(digest.style).toBe("Оповідач-бабуся");
  });
  it("adding episodes counts as background work and in the estimate", () => {
    const work: ScenarioWork = { plan: false, extend: { count: 3, wish: "", write: true }, pending: [], total: 0, done: 0, failed: [], startedAt: "t", beatAt: "t" };
    expect(scenarioWorkActive(work)).toBe(true);
    expect(scenarioWorkSecondsLeft(work)).toBe(210);
    expect(scenarioWorkSecondsLeft({ ...work, extend: { count: 3, wish: "", write: false } })).toBe(60);
  });
  it("format and age are explicit; old explainers become documentaries for teens", () => {
    expect(formatOf({ kind: "explainer" })).toBe("documentary");
    expect(formatOf({ kind: "cartoon" })).toBe("cartoon");
    expect(formatOf({ kind: "explainer", format: "realistic" })).toBe("realistic");
    expect(ageOf({ audience: "kids" })).toBe("10-14");
    expect(ageOf({ audience: "adults" })).toBe("adult");
  });
  it("«5–7 хвилин» means 5–7 minutes of narration", () => {
    const t = lengthTarget({ minutes: 5, minutesMax: 7 });
    expect(t.label).toBe("5–7 хв");
    expect(t.aim).toBe(780);
    expect(t.min).toBe(618);
    expect(lengthTarget({ minutes: 3 }).label).toBe("3 хв");
    expect(minutesOf([{ narration: Array(260).fill("слово").join(" ") }])).toBe(2);
  });
  it("a documentary asks Pictory for real footage and never adds a drawn look", () => {
    const text = pictoryScript({ request: { title: "Міфи", idea: "і", kind: "explainer", audience: "kids", episodes: 3, minutes: 5, sourceText: "", format: "documentary", consistent: true }, look: "friendly young storyteller boy" }, episode, 0);
    expect(text).not.toContain("storyteller");
    expect(text).toContain("РЕАЛЬНІ стокові відео або фото");
  });
  it("the analysis before the plan has facts, doubts and must / nice / later lists", () => {
    const brief = { summary: "Серія про легенди Києва для 10–14", facts: ["Легенда про Кия — «Повість минулих літ»"], doubtful: ["Змій Горинич — російські билини"], must: ["реальні місця"], nice: [], later: ["окремий сезон про Карпати"] };
    expect(scenarioBriefSchema.parse(brief).facts).toHaveLength(1);
    expect(scenarioBriefSchema.safeParse({ ...brief, summary: "" }).success).toBe(false);
    const work: ScenarioWork = { plan: false, analyze: true, pending: [], total: 0, done: 0, failed: [], startedAt: "t", beatAt: "t" };
    expect(scenarioWorkActive(work)).toBe(true);
  });
});

describe("sceneBudget", () => {
  it("aims 10 % above the target and splits it into scenes of ~65 words", () => {
    const b = sceneBudget(780); // 6 min
    expect(b.words).toBe(858);
    expect(b.scenes).toBe(13);
    expect(b.perScene * b.scenes).toBeGreaterThanOrEqual(850);
  });
  it("keeps 2–30 scenes", () => {
    expect(sceneBudget(50).scenes).toBe(2);
    expect(sceneBudget(5000).scenes).toBe(30);
  });
});
