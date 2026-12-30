import { describe, expect, it } from "vitest";
import { GATE_MAX_ROUNDS, afterCheck, afterScreenChange, gateIssues, gateVerdict, gateView, heldText, isHeldDeck, narrationHash, newGate, resumeGate, startFix, withRound, type GateIssue, type GateRound } from "./release-gate";
import type { LessonSlide } from "./lesson-slide-plan";

const good = { facts: 5, age: 5, safety: 5, clarity: 4, visuals: 4 };
const issue = (slide: number, severity: GateIssue["severity"] = "critical", where: GateIssue["where"] = "narration"): GateIssue => ({ slide, severity, where, problem: `помилка ${slide}`, fix: "виправ" });
const round = (issues: GateIssue[] = [], scores: Record<string, number> = good, stage: GateRound["stage"] = "text"): GateRound => ({ round: 1, stage, issues, summary: "Підсумок.", scores, model: "m", at: "2026-12-30T00:00:00Z" });
const slide = (extra: object = {}) => ({ heading: "h", takeaway: "", caption: "", photoQuery: "", narration: "n", ...extra }) as LessonSlide;

describe("the release gate (D-265)", () => {
  it("lets a lesson through only without critical remarks and low scores", () => {
    const gate = { ...newGate(), round: 1 };
    expect(afterCheck(gate, round())).toBe("pass");
    expect(afterCheck(gate, round([issue(2, "minor")]))).toBe("pass");
    expect(afterCheck(gate, round([issue(2)]))).toBe("fix");
    expect(afterCheck(gate, round([issue(2, "minor")], { ...good, facts: 3 }))).toBe("fix");
    expect(afterCheck(gate, round([], { ...good, facts: 3 }))).toBe("again");
  });
  it("goes on fixing until the money guard, then holds and never releases", () => {
    expect(afterCheck({ ...newGate(), round: GATE_MAX_ROUNDS - 1 }, round([issue(2)]))).toBe("fix");
    expect(afterCheck({ ...newGate(), round: GATE_MAX_ROUNDS }, round([issue(2)]))).toBe("hold");
    const held = { ...withRound(newGate("held"), round([issue(2)])), round: GATE_MAX_ROUNDS };
    expect(isHeldDeck(heldText(held))).toBe(true);
    expect(gateVerdict(held, [{ narration: "n" }])).toBe("hold");
    expect(resumeGate(held)).toMatchObject({ status: "fix", round: 0, todo: [2] });
  });
  it("drops remarks about the app's closing slide and never stops on a slide that does not exist", () => {
    const plan = { slides: [slide({ cover: true }), slide(), slide({ outro: true })] };
    expect(gateIssues({ issues: [issue(3), issue(2), issue(2), issue(40)] }, plan)).toMatchObject([{ slide: 2, severity: "critical" }, { slide: 40, severity: "minor" }]);
  });
  it("reuses its verdict for YouTube only while the words are the same", () => {
    const slides = [{ narration: "один" }, { narration: "два" }];
    const passed = { ...withRound(newGate("passed"), round()), hash: narrationHash(slides) };
    expect(gateVerdict(passed, slides)).toBe("publish");
    expect(gateVerdict(passed, [{ narration: "один" }, { narration: "три" }])).toBeNull();
    expect(gateVerdict({ ...withRound(newGate("audit"), round([issue(1)])), hash: narrationHash(slides) }, slides)).toBe("hold");
    expect(gateVerdict({ ...withRound(newGate("waived"), round([issue(1)])) }, slides)).toBe("publish");
    expect(gateVerdict(undefined, slides)).toBeNull();
  });
  it("keeps the small remarks of the text check after the pictures check, until they are accepted", () => {
    const gate = withRound(withRound(newGate("passed"), round([issue(4, "minor")])), round([], { ...good, visuals: 1 }, "pictures"));
    expect(gateView(gate)).toMatchObject({ blocked: false, critical: [], minor: [{ slide: 4 }] });
    expect(gateView({ ...gate, accepted: "now" })!.minor).toEqual([]);
  });
  it("gives the editor every named slide once", () => {
    expect(startFix(newGate(), [issue(7), issue(2, "minor"), issue(7, "critical", "picture")]).todo).toEqual([2, 7]);
  });
  it("reads the lesson again when its screen text was shortened after the check", () => {
    const passed = { ...withRound(newGate("passed"), round()), round: GATE_MAX_ROUNDS, hash: narrationHash([{ narration: "n" }]) };
    expect(afterScreenChange(passed)).toMatchObject({ status: "check", hash: undefined, round: GATE_MAX_ROUNDS - 2 });
    expect(gateVerdict(afterScreenChange(passed, true), [{ narration: "n" }])).toBeNull();
    expect(afterScreenChange({ ...passed, status: "waived" }).status).toBe("waived");
  });
});
