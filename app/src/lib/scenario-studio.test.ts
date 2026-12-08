import { describe, expect, it } from "vitest";
import { bulkEstimateUsd, cleanVideoUrl, formatWait, isConsistent, narrationOnly, pictoryScript, scenarioRequestSchema, scenarioWorkActive, scenarioWorkSecondsLeft, styleSample, type ScenarioEpisode, type ScenarioWork } from "./scenario-studio";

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
    expect(bulkEstimateUsd(7)).toBe(0.14);
    const work: ScenarioWork = { plan: false, pending: [1, 2, 3, 4, 5, 6, 7], total: 8, done: 1, failed: [], startedAt: "t", beatAt: "t" };
    expect(scenarioWorkActive(work)).toBe(true);
    expect(scenarioWorkSecondsLeft(work)).toBe(100);
    expect(formatWait(100)).toBe("близько 2 хв");
    expect(formatWait(40)).toBe("близько хвилини");
    expect(scenarioWorkActive({ ...work, pending: [] })).toBe(false);
  });
  it("takes a style sample from a written episode that is not being rewritten", () => {
    const empty: ScenarioEpisode = { title: "x", logline: "y" };
    expect(styleSample({ episodes: [empty, episode] })).toContain("Тихо в гнізді.");
    expect(styleSample({ episodes: [empty, episode] }, [1])).toBeNull();
  });
});
