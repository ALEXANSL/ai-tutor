import { describe, expect, it } from "vitest";
import { cleanVideoUrl, narrationOnly, pictoryScript, scenarioRequestSchema, type ScenarioEpisode } from "./scenario-studio";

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
});
