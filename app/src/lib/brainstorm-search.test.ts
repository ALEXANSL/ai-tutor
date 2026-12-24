import { expect, it } from "vitest";
import { bestFragments, excerpt, fragmentsOf, type Fragment } from "./brainstorm-search";

it("lists the parent's comments first and tolerates an unfinished discussion", () => {
  const message = (speaker: "alex" | "claude", text: string) => ({ round: 1, speaker, text, at: "2026-12-20T10:00:00Z" });
  const fragments = fragmentsOf({
    messages: [message("alex", "перший"), message("claude", "репліка"), message("alex", "другий")],
    summary: { verdict: "висновок", agreed: ["згода"], nextSteps: ["крок"], disagreements: ["розбіжність"] },
  });
  expect(fragments.map(f => f.text)).toEqual(["другий", "перший", "висновок", "згода", "крок", "розбіжність"]);
  expect(fragmentsOf({ summary: null, messages: null })).toEqual([]);
});
it("explains a match with the fragments that hold most of the words", () => {
  const list: Fragment[] = [{ kind: "comment", text: "Курс для дорослих" }, { kind: "agreed", text: "Озвучення курсу пізніше" }, { kind: "next", text: "Інше" }];
  expect(bestFragments(list, "озвучення курсу").map(f => f.kind)).toEqual(["agreed", "comment"]);
  expect(bestFragments(list, "%")).toEqual([]);
});
it("cuts a long text around the match", () => {
  const long = `${"вступ ".repeat(60)}озвучення курсу ${"кінець ".repeat(60)}`;
  const piece = excerpt(long, "озвучення");
  expect(piece).toMatch(/^….*озвучення курсу.*…$/);
  expect(piece.length).toBeLessThanOrEqual(182);
  expect(excerpt("**Коротко**", "коротко")).toBe("Коротко");
});
