import { describe, expect, it } from "vitest";
import { quoted, settleFacts, type FactClaim } from "./fact-check";
import { textbookPages, topicOf } from "./textbook-pages";

const material = "У 336 р. до н. е. царем Македонії став двадцятирічний Александр. Його вихователем був видатний філософ Арістотель.";
const claim = (patch: Partial<FactClaim>): FactClaim => ({ n: 0, slide: 4, also: [], claim: "Александр став царем 336 р. до н. е.", verdict: "true", source: "lesson", evidence: "336 р. до н. е. царем Македонії став двадцятирічний Александр", correct: "", ...patch });

describe("fact check (D-265)", () => {
  it("accepts a quotation only when it stands in the material", () => {
    expect(quoted(material, "Його вихователем був видатний філософ Арістотель")).toBe(true);
    expect(quoted(material, "Його вихователем був знаменитий полководець Парменіон, друг царя Філіппа")).toBe(false);
    expect(quoted(material, "Арістотель")).toBe(false);
  });
  it("leaves an invented quotation and an invented link open, then calls them a fact without a source", () => {
    const claims = [claim({}), claim({ claim: "Мав 100 слонів", evidence: "Александр мав у війську рівно сто бойових слонів" }), claim({ claim: "Народився в Пеллі", source: "web", evidence: "https://made.up/page" })];
    const first = settleFacts(claims, material, ["https://uk.wikipedia.org/wiki/A"], false);
    expect(first.confirmed).toHaveLength(1);
    expect(first.open?.map(c => c.claim)).toEqual(["Мав 100 слонів", "Народився в Пеллі"]);
    expect(first.done).toBeUndefined();
    const last = settleFacts(first.open!, material, ["https://made.up/page?utm_source=openai"], true);
    expect(last.done).toBe(true);
    expect(last.confirmed.map(c => c.claim)).toEqual(["Народився в Пеллі"]);
    expect(last.issues[0]).toMatchObject({ slide: 4, severity: "critical", where: "narration" });
  });
  it("sends a wrong fact to the editor with the right one", () => {
    const state = settleFacts([claim({ verdict: "false", correct: "Царем він став 336 р. до н. е." })], material, [], false);
    expect(state.done).toBe(true);
    expect(settleFacts([claim({ verdict: "false", also: [9] })], material, [], false).issues.map(issue => issue.slide)).toEqual([4, 9]);
    expect(state.issues[0]!.fix).toContain("336");
  });
});

describe("textbook pages of a lesson (D-265)", () => {
  const hit = (materialId: string, page: number, snippet = "текст") => ({ materialId, title: materialId, page, snippet });
  it("takes the pages named in the request from the book they were found in", () => {
    const wishes = "Підготуй новий урок наперед до теми підручника «Кругові діаграми». Візьми її з підручника предмета (сторінки 161–164).";
    expect(topicOf(wishes)).toBe("Кругові діаграми");
    expect(textbookPages([hit("part2", 20), hit("part1", 162)], wishes)).toMatchObject({ materialId: "part1", pages: [161, 162, 163, 164] });
  });
  it("otherwise takes the best page with its neighbours and never the contents page", () => {
    expect(textbookPages([hit("geo", 8, "§ 31. Клімат .  .  .  .  .  .  . 140"), hit("geo", 142), hit("geo", 150), hit("geo", 220)], "")).toMatchObject({ pages: [140, 141, 142, 143, 144, 145, 146, 150] });
    expect(textbookPages([], "")).toBeNull();
  });
});
