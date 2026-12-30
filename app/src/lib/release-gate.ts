import { z } from "zod";
import type { LessonSlidePlan } from "./lesson-slide-plan";

/**
 * D-265 (Alex 2026-12-30): «урок має готуватись тільки після повного вирішення критичних зауважень».
 * Between the written plan and anything paid or public (pictures, voice, video, YouTube) stands the
 * release gate: the independent reviewer checks the slides exactly as the viewer will see them, the
 * editor fixes every critical remark, the reviewer checks again, until no critical remark is left.
 * Remarks about content and pictures are critical, about style and font size are not: those wait for
 * the parent, who accepts them or picks the ones to fix. Pure rules (no I/O), unit-tested.
 */
export const GATE_CRITERIA = ["facts", "age", "safety", "clarity", "visuals"] as const;
export const GATE_LABELS: Record<(typeof GATE_CRITERIA)[number], string> = { facts: "Факти", age: "Вік", safety: "Безпека", clarity: "Ясність", visuals: "Картинки" };

export const gateReviewSchema = z.object({
  scores: z.object({ facts: z.number(), age: z.number(), safety: z.number(), clarity: z.number(), visuals: z.number() }),
  summary: z.string(),
  issues: z.array(z.object({
    slide: z.number(),
    severity: z.enum(["critical", "minor"]),
    where: z.enum(["narration", "screen", "picture"]),
    problem: z.string(),
    fix: z.string(),
  })),
});
export type GateReview = z.infer<typeof gateReviewSchema>;
export type GateIssue = GateReview["issues"][number];

export interface GateRound {
  round: number;
  /** "text": the whole lesson; "pictures": the finished pictures against the text. */
  stage: "text" | "pictures";
  issues: GateIssue[];
  summary: string;
  scores: Record<string, number>;
  model: string;
  at: string;
}

export interface ReleaseGate {
  /** check: the reviewer reads the slides; fix: the editor works on the last round's remarks; pictures:
   * the text is clean, pictures are being made and checked; passed: may be voiced and published;
   * held: critical remarks are left after every attempt, nothing is released; waived: the parent said the
   * remarks are wrong; audit: a ready lesson was only checked, nothing was changed. */
  status: "check" | "fix" | "pictures" | "passed" | "held" | "waived" | "audit";
  /** Checks since the last start: the guard against an endless paid loop. */
  round: number;
  /** Every check, oldest first (the newest GATE_KEEP_ROUNDS). */
  rounds: GateRound[];
  /** status "fix": the slides (from 1) the editor has not rewritten yet. */
  todo?: number[];
  /** status "fix": the remarks being fixed. */
  fixing?: GateIssue[];
  /** How many times the pictures were sent back; after GATE_PICTURE_ROUNDS a wrong picture is removed. */
  pictureRounds?: number;
  /** Roles whose main model failed: the reserve model works. */
  fallback?: ("review" | "editor")[];
  /** A ready lesson is being repaired: its old version comes back if the repair does not succeed. */
  repair?: true;
  /** A repair: the slides as they were before it (a repair that changes nothing makes nothing anew). */
  untouched?: string;
  /** The narration the reviewer accepted or audited (see narrationHash). */
  hash?: string;
  /** The parent accepted the remaining small remarks as they are. */
  accepted?: string;
}

export const GATE_MAX_ROUNDS = 8;
export const GATE_PICTURE_ROUNDS = 2;
export const GATE_KEEP_ROUNDS = 14;
export const HELD_PREFIX = "Урок не пройшов перевірку рецензента";

export const newGate = (status: ReleaseGate["status"] = "check", old?: Pick<ReleaseGate, "rounds"> | null): ReleaseGate => ({ status, round: 0, rounds: old?.rounds ?? [] });

/** Short stable fingerprint of what the voice says (FNV-1a, not a security hash). */
export function narrationHash(slides: readonly { narration: string }[]) {
  let hash = 0x811c9dc5;
  for (const char of slides.map(s => s.narration.trim()).join("\n")) { hash ^= char.codePointAt(0)!; hash = Math.imul(hash, 0x01000193); }
  return `${slides.length}-${(hash >>> 0).toString(16)}`;
}

/**
 * The reviewer's answer as the gate uses it. The closing slide is the app's own text, so remarks on it
 * are dropped; the title slide has only the title and the «що дізнаєшся» list. A remark about a slide
 * that does not exist cannot stop a lesson.
 */
export function gateIssues(review: Pick<GateReview, "issues">, plan: Pick<LessonSlidePlan, "slides">, extra: GateIssue[] = []): GateIssue[] {
  const seen = new Set<string>();
  return [...extra, ...review.issues].flatMap(issue => {
    const slide = Math.round(issue.slide), target = plan.slides[slide - 1];
    if (target?.outro || !issue.problem.trim()) return [];
    const key = `${slide}|${issue.where}|${issue.problem.trim()}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ slide, severity: target ? issue.severity : "minor" as const, where: issue.where, problem: issue.problem.trim().slice(0, 500), fix: issue.fix.trim().slice(0, 700) }];
  }).slice(0, 60);
}

export const criticalOf = (issues: readonly GateIssue[]) => issues.filter(issue => issue.severity === "critical");
export const lowScores = (scores: Record<string, number>) => GATE_CRITERIA.filter(key => (scores[key] ?? 5) < (key === "facts" || key === "safety" ? 4 : 3));

/** Does this round stop the lesson? A low score stops it too, whatever the named remarks are. */
export const roundBlocks = (round: Pick<GateRound, "issues" | "scores" | "stage">) => criticalOf(round.issues).length > 0 || (round.stage === "text" && lowScores(round.scores).length > 0);

export const lastRound = (gate: Pick<ReleaseGate, "rounds"> | null | undefined) => gate?.rounds.at(-1);

/** What follows a check. A low score without a critical remark sends every named remark to the editor. */
export function afterCheck(gate: ReleaseGate, round: GateRound): "pass" | "fix" | "again" | "hold" {
  if (!roundBlocks(round)) return "pass";
  if (gate.round >= GATE_MAX_ROUNDS) return "hold";
  return round.issues.some(issue => issue.slide >= 1) ? "fix" : "again";
}

export function withRound(gate: ReleaseGate, round: GateRound): ReleaseGate {
  return { ...gate, rounds: [...gate.rounds, round].slice(-GATE_KEEP_ROUNDS) };
}

/** Starts fixing: critical remarks, and the small ones along the way (the editor is there anyway). */
export function startFix(gate: ReleaseGate, issues: GateIssue[]): ReleaseGate {
  return { ...gate, status: "fix", fixing: issues, todo: [...new Set(issues.map(issue => issue.slide))].filter(n => n >= 1).sort((a, b) => a - b) };
}

/** «Доопрацювати ще раз» on a held lesson: a fresh set of attempts from its last remarks. */
export function resumeGate(gate: ReleaseGate): ReleaseGate {
  const last = lastRound(gate);
  const next: ReleaseGate = { ...gate, round: 0, pictureRounds: 0, fallback: undefined };
  return last && roundBlocks(last) && last.issues.length ? startFix(next, last.issues) : { ...next, status: "check" };
}

/** The checkbox value of a remark: the same remark keeps it across page loads. */
export const remarkKey = (issue: Pick<GateIssue, "slide" | "where" | "problem">) => `${issue.slide}|${issue.where}|${issue.problem.slice(0, 80)}`;

export interface GateView {
  /** Critical remarks that still stand. */
  critical: GateIssue[];
  /** Small remarks waiting for the parent. */
  minor: GateIssue[];
  /** Low scores, when no critical remark explains them. */
  low: string[];
  rounds: GateRound[];
  /** The lesson may not go to YouTube. */
  blocked: boolean;
  /** The remarks belong to another text than the lesson has now. */
  outdated: boolean;
}

/** What the lesson page shows: the last check's remarks. A pictures check speaks only about pictures, so
 * the last text check's small remarks stay with it. */
export function gateView(gate: ReleaseGate | null | undefined, hash?: string): GateView | null {
  if (!gate) return null;
  const last = lastRound(gate);
  if (!last) return { critical: [], minor: [], low: [], rounds: [], blocked: gate.status === "held", outdated: false };
  const text = last.stage === "pictures" ? gate.rounds.findLast(round => round.stage === "text") : undefined;
  const minor = [...(text?.issues ?? []), ...last.issues].filter(issue => issue.severity === "minor");
  const waived = gate.status === "waived";
  const outdated = !!hash && !!gate.hash && gate.hash !== hash;
  return {
    critical: criticalOf(last.issues), minor: gate.accepted ? [] : minor,
    low: (last.stage === "text" ? lowScores(last.scores) : []).map(key => `${GATE_LABELS[key]}: ${last.scores[key]} з 5`),
    rounds: gate.rounds, blocked: !waived && roundBlocks(last), outdated,
  };
}

/** The gate already judged exactly this narration: YouTube needs no second paid check. */
export function gateVerdict(gate: ReleaseGate | null | undefined, slides: readonly { narration: string }[]): "publish" | "hold" | null {
  if (!gate) return null;
  if (gate.status === "waived") return "publish";
  if (gate.status === "held") return "hold";
  if (!gate.hash || gate.hash !== narrationHash(slides) || !lastRound(gate)) return null;
  return gate.status === "passed" || gate.status === "audit" ? (roundBlocks(lastRound(gate)!) ? "hold" : "publish") : null;
}

/** The words on the screen changed after the check: the reviewer reads them again. Where the lesson is
 * only laid out anew, its verdict is dropped and the check comes before YouTube. */
export function afterScreenChange(gate: ReleaseGate, layoutOnly = false): ReleaseGate {
  if (gate.status !== "passed" && gate.status !== "audit") return gate;
  return layoutOnly || gate.status === "audit" ? { ...gate, hash: undefined }
    : { ...gate, status: "check", hash: undefined, fixing: undefined, todo: undefined, round: Math.min(gate.round, GATE_MAX_ROUNDS - 2) };
}

export function heldText(gate: ReleaseGate) {
  const left = criticalOf(lastRound(gate)?.issues ?? []).length;
  return `${HELD_PREFIX}: після ${gate.round} перевірок ${left ? `лишилося критичних зауважень: ${left}` : "оцінка все ще низька"}. Урок не озвучено й нікуди не викладено.`;
}
export const isHeldDeck = (error: string | null | undefined) => (error ?? "").startsWith(HELD_PREFIX);
