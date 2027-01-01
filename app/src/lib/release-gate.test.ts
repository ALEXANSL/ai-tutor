import { describe, expect, it } from "vitest";
import { GATE_FIXES, GATE_MAX_ROUNDS, GATE_SLIDE_FIXES, afterCheck, afterFinishedLook, boundedFix, boundedTextGate, afterScreenChange, cutSlides, gateIssues, gateVerdict, gateView, heldText, isHeldDeck, narrationHash, newGate, resumeGate, startFix, withRound, type GateIssue, type GateRound } from "./release-gate";
import type { LessonSlide } from "./lesson-slide-plan";

const good = { facts: 5, age: 5, safety: 5, clarity: 4, visuals: 4 };
const issue = (slide: number, severity: GateIssue["severity"] = "critical", where: GateIssue["where"] = "narration"): GateIssue => ({ slide, severity, where, problem: `помилка ${slide}`, fix: "виправ" });
const round = (issues: GateIssue[] = [], scores: Record<string, number> = good, stage: GateRound["stage"] = "text"): GateRound => ({ round: 1, stage, issues, summary: "Підсумок.", scores, model: "m", at: "2026-12-30T00:00:00Z" });
const slide = (extra: object = {}) => ({ heading: "h", takeaway: "", caption: "", photoQuery: "", narration: "n", ...extra }) as LessonSlide;

describe("the release gate (D-265)", () => {
  it("keeps every critical remark of a long lesson when many small ones came first", () => {
    const long = { slides: Array.from({ length: 51 }, (_, i) => ({ heading: `${i}`, narration: "x" })) } as Parameters<typeof gateIssues>[1];
    const remark = (slide: number, severity: "minor" | "critical", problem: string): GateIssue => ({ slide, severity, where: "screen", problem, fix: "f" });
    const all = [...Array.from({ length: 70 }, (_, i) => remark(i % 50 + 1, "minor", `small ${i}`)), ...Array.from({ length: 20 }, (_, i) => remark(i + 1, "critical", `wrong ${i}`))];
    expect(gateIssues({ issues: all }, long).filter(i => i.severity === "critical")).toHaveLength(20);
  });

  const plan = { slides: [slide({ cover: true }), ...Array.from({ length: 12 }, (_, i) => slide({ heading: `s${i + 2}` })), slide({ reading: true }), slide({ outro: true })] };
  const at = (tries: Record<string, number>, extra = {}) => ({ ...newGate(), round: 3, tries, ...extra });
  it("lets a lesson through only without critical remarks; a low score alone is an opinion (D-268)", () => {
    const gate = { ...newGate(), round: 1 };
    expect(afterCheck(gate, round(), plan).action).toBe("pass");
    expect(afterCheck(gate, round([issue(2, "minor")]), plan).action).toBe("pass");
    // Small remarks go to the editor only together with a critical one on the same slide.
    expect(afterCheck(gate, round([issue(2), issue(2, "minor", "screen"), issue(3, "minor")]), plan)).toMatchObject({ action: "fix", fix: [{ slide: 2 }, { slide: 2 }] });
    expect(afterCheck(gate, round([issue(2, "minor")], { ...good, facts: 3 }), plan).action).toBe("pass");
    expect(afterCheck(gate, round([], { ...good, facts: 3 }), plan).action).toBe("pass");
  });
  it("gives a remark two fixes, then the slide leaves the lesson with what depends on it", () => {
    expect(afterCheck(at({ 4: 1 }), round([issue(4)]), plan, [4])).toMatchObject({ action: "fix", cut: [] });
    expect(afterCheck(at({ 4: GATE_FIXES }), round([issue(4)]), plan, [4], [5])).toMatchObject({ action: "pass", cut: [4, 5] });
    // A new mistake on a slide fixed twice gets one more fix, not a fourth.
    expect(afterCheck(at({ 4: GATE_FIXES }), round([issue(4)]), plan)).toMatchObject({ action: "fix", cut: [] });
    expect(afterCheck(at({ 4: GATE_SLIDE_FIXES }), round([issue(4), issue(6)]), plan)).toMatchObject({ action: "fix", cut: [4], fix: [{ slide: 6 }] });
    expect(afterCheck({ ...at({}), round: GATE_MAX_ROUNDS }, round([issue(4)]), plan)).toMatchObject({ action: "pass", cut: [4] });
  });
  it("takes off only the picture when only the picture is wrong", () => {
    expect(afterCheck(at({ 4: GATE_FIXES }), round([issue(4, "critical", "picture")]), plan, [4])).toMatchObject({ action: "fix", dropPictures: [4], cut: [] });
    const off = { slides: plan.slides.map((s, i) => i === 3 ? { ...s, pictureOff: true } : s) };
    expect(gateIssues({ issues: [issue(4, "critical", "picture")] }, off)).toMatchObject([{ severity: "minor" }]);
  });
  it("never cuts the title or the author's text, and holds only a lesson that would fall apart", () => {
    expect(afterCheck(at({ 1: 2, 14: 2 }), round([issue(1), issue(14)]), plan, [1, 14])).toMatchObject({ action: "pass", cut: [], issues: [{ severity: "minor" }, { severity: "minor" }] });
    const many = [2, 3, 4, 5, 6];
    expect(afterCheck(at(Object.fromEntries(many.map(n => [n, 2]))), round(many.map(n => issue(n))), plan, many).action).toBe("hold");
    const held = withRound(newGate("held"), round(many.map(n => issue(n))));
    expect(isHeldDeck(heldText(held))).toBe(true);
    expect(gateVerdict(held, [{ narration: "n" }])).toBe("hold");
    expect(resumeGate({ ...held, round: 5, tries: { 2: 2 } })).toMatchObject({ status: "fix", round: 0, tries: undefined, qualityFixCycles: 1 });
  });
  it("moves every slide number after a cut", () => {
    const done = cutSlides(plan, at({ 3: 1, 4: 2, 6: 1 }), [issue(3), issue(4), issue(6)], [4]);
    expect(done.plan.slides).toHaveLength(plan.slides.length - 1);
    expect(done.issues.map(i => i.slide)).toEqual([3, 5]);
    expect(done.gate).toMatchObject({ tries: { 3: 1, 5: 1 }, cut: [{ heading: "s4", problem: "помилка 4" }] });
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
  it("reads only the changed slides again when its screen text was shortened after the check", () => {
    const passed = { ...withRound(newGate("passed"), round()), round: GATE_MAX_ROUNDS, hash: narrationHash([{ narration: "n" }]) };
    expect(afterScreenChange({ ...passed, tries: { 3: 2, 4: 2 } }, [3])).toMatchObject({ status: "check", hash: undefined, scope: [3], tries: { 3: 1, 4: 2 } });
    expect(gateVerdict(afterScreenChange(passed, [3], true), [{ narration: "n" }])).toBeNull();
    expect(afterScreenChange({ ...passed, status: "waived" }, [3]).status).toBe("waived");
  });
});

describe("bounded release gate: never publish a known critical error", () => {
  it("accepts a clean reading and sends only named critical slides for correction", () => {
    const gate = newGate();
    expect(boundedTextGate(gate, gate, round()).status).toBe("pictures");
    const fixed = boundedTextGate(gate, gate, round([issue(2), issue(3, "minor")]));
    expect(fixed).toMatchObject({ status: "fix", qualityFixCycles: 1, todo: [2] });
  });
  it("holds a failed targeted recheck, including a title or an author's passage", () => {
    const fixed = { ...boundedFix(newGate(), [issue(1), issue(14)]), scope: [1, 14] };
    const left = boundedTextGate(fixed, fixed, round([issue(1), issue(14)]));
    expect(left.status).toBe("held");
    expect(gateView(left)).toMatchObject({ blocked: true, critical: [issue(1), issue(14)] });
    expect(left.cut).toBeUndefined();
    expect(gateVerdict(left, [])).toBe("hold");
  });
  it("permits two total correction passes, then holds rather than deleting material", () => {
    const first = boundedFix(newGate(), [issue(2)]);
    const second = boundedFix(first, [issue(3, "critical", "picture")]);
    expect(second).toMatchObject({ status: "fix", qualityFixCycles: 2 });
    expect(boundedFix(second, [issue(4)])).toMatchObject({ status: "held", qualityFixCycles: 2 });
  });
  it("holds a final PDF disagreement instead of downgrading it", () => {
    const p = { slides: [slide({ cover: true }), slide(), slide({ outro: true })] };
    const result = afterFinishedLook(newGate("passed"), [{ slide: 2, problem: "Wrong label", fix: "Correct it" }], p, false);
    expect(result.status).toBe("held");
    expect(gateView(result)).toMatchObject({ blocked: true, critical: [{ slide: 2, severity: "critical" }] });
  });
});
