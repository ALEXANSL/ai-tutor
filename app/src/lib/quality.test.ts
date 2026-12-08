import { describe, expect, it } from "vitest";
import { briefForAuthor, keepFoundSources, leftForAlex, needsFix, type QualityReview, type ResearchBrief } from "./quality";
import { nextTeamRole, type DeckReview, type DeckTeamState } from "./deck-team";

const brief: ResearchBrief = {
  summary: "Урок про Марафонську битву", audience: "6 клас", format: "15–20 хв",
  must: ["хід битви"], nice: ["легенда про гінця"], later: ["Саламін"],
  methods: [{ name: "Карта перед розповіддю", apply: "показати Аттику", source: "https://example.org/method" }],
  facts: [
    { fact: "Битва була 490 р. до н. е.", sources: ["https://en.wikipedia.org/wiki/Battle_of_Marathon"] },
    { fact: "Гінець пробіг 42 км", sources: ["https://invented.example/run"] },
  ],
  corrections: [{ claim: "Марафон — у Спарті", correct: "Марафон — в Аттиці", source: "https://en.wikipedia.org/wiki/Battle_of_Marathon/" }],
  doubtful: [],
  sources: [{ title: "", url: "https://en.wikipedia.org/wiki/Battle_of_Marathon" }, { title: "Fake", url: "https://invented.example/run" }],
};

describe("keepFoundSources (D-175)", () => {
  it("keeps only URLs the web search returned and turns unsourced facts into doubts", () => {
    const kept = keepFoundSources(brief, [{ url: "https://en.wikipedia.org/wiki/Battle_of_Marathon", title: "Battle of Marathon" }]);
    expect(kept.web).toBe(true);
    expect(kept.facts.map(f => f.fact)).toEqual(["Битва була 490 р. до н. е."]);
    expect(kept.doubtful).toEqual(["Гінець пробіг 42 км"]);
    expect(kept.sources).toEqual([{ title: "Battle of Marathon", url: "https://en.wikipedia.org/wiki/Battle_of_Marathon" }]);
    expect(kept.methods[0]!.source).toBe("");
    expect(kept.corrections[0]!.source).toBe("https://en.wikipedia.org/wiki/Battle_of_Marathon");
  });
  it("marks a brief without any search as not from the web", () => {
    expect(keepFoundSources(brief, undefined).web).toBe(false);
    expect(keepFoundSources(brief, []).facts).toHaveLength(2);
  });
  it("gives the author a compact brief", () => {
    const author = briefForAuthor(brief)!;
    expect(author.verifiedFacts).toHaveLength(2);
    expect(author.corrections[0]).toContain("→");
    expect(briefForAuthor(null)).toBeNull();
  });
});

const review = (patch: Partial<QualityReview> = {}): QualityReview => ({
  verdict: "pass", scores: { request: 5, rules: 5, facts: 5, craft: 4 }, issues: [], report: "Добре.", ...patch,
});
describe("needsFix / leftForAlex (D-175)", () => {
  it("passes a clean review", () => expect(needsFix(review())).toBe(false));
  it("sends back on a major issue, a low score or a fix verdict", () => {
    const issue = { where: "серія 2", severity: "major" as const, rule: "тривалість", problem: "2 хв замість 5–7", fix: "дописати", source: "" };
    expect(needsFix(review({ issues: [issue] }))).toBe(true);
    expect(needsFix(review({ scores: { request: 3, rules: 5, facts: 5, craft: 5 } }))).toBe(true);
    expect(needsFix(review({ verdict: "fix" }))).toBe(true);
    expect(needsFix(review({ issues: [{ ...issue, severity: "minor" }] }))).toBe(false);
  });
  it("shows Alex critical issues, and major ones only when facts are weak", () => {
    const major = { where: "1", severity: "major" as const, rule: "", problem: "p", fix: "f", source: "" };
    const critical = { ...major, severity: "critical" as const };
    expect(leftForAlex(review({ issues: [major, critical] }))).toEqual([critical]);
    expect(leftForAlex(review({ issues: [major], scores: { request: 5, rules: 5, facts: 2, craft: 5 } }))).toEqual([major]);
  });
});

const deckReview = (verdict: DeckReview["verdict"]): DeckReview => ({ verdict, scores: { facts: 5, coverage: 5, age: 5, pedagogy: 5, voice: 5, visuals: 5 }, summary: "", fixes: [] });
describe("deck team order with research and the second review round (D-175)", () => {
  const filled = { factSheet: {} as never, brief: {} as never, script: { slides: [] }, draft: { slides: [] } } satisfies DeckTeamState;
  it("researches after the analyst, before the council", () => {
    expect(nextTeamRole({ factSheet: {} as never })).toBe("research");
    expect(nextTeamRole({ factSheet: {} as never, research: { skipped: "off" } })).toBe("council");
  });
  it("does not research decks already past the council", () => expect(nextTeamRole({ factSheet: {} as never, brief: {} as never })).toBe("teacher"));
  it("re-reviews once after the editor when the recheck is on", () => {
    expect(nextTeamRole({ ...filled, review: deckReview("revise"), edited: true, recheck: true })).toBe("review");
    expect(nextTeamRole({ ...filled, review: deckReview("revise"), edited: false, recheck: true, round: 2 })).toBe("editor");
    expect(nextTeamRole({ ...filled, review: deckReview("revise"), edited: true, recheck: true, round: 2 })).toBeUndefined();
    expect(nextTeamRole({ ...filled, review: deckReview("revise"), edited: true })).toBeUndefined();
    expect(nextTeamRole({ ...filled, review: deckReview("ok"), recheck: true })).toBeUndefined();
  });
});
