import { z } from "zod";
import type { FactState } from "./fact-check";
import type { LessonSlidePlan } from "./lesson-slide-plan";

/**
 * D-265 (Alex 2026-12-30): «урок має готуватись тільки після повного вирішення критичних зауважень».
 * Between the written plan and anything paid or public (pictures, voice, video, YouTube) stands the
 * release gate: the independent reviewer reads the whole lesson once, thoroughly; the editor fixes every
 * critical remark; the reviewer then looks only at the slides just changed. A release gets at most two targeted correction passes; an unresolved critical mistake holds the complete
 * draft. It may never be deleted or downgraded to obtain a passing verdict.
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
  /** Actual reviewer models for the parts of a long reading. */
  models?: string[];
  at: string;
  /** Only these slides (from 1) were read; the other remarks are carried over. Missing: the whole lesson. */
  scope?: number[];
  /** The whole lesson was read in parts: nothing in it needs another reading before a repair. */
  deep?: true;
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
  /** status "check": only these slides changed since the last check. Missing: the whole lesson is read. */
  scope?: number[];
  /** A repair: these known remarks are fixed before the lesson is read, so it is read whole once, already corrected. */
  early?: GateIssue[];
  /** Slide number -> how many times the editor has rewritten it because of a remark. */
  tries?: Record<string, number>;
  /** Slides taken out of the lesson because a mistake on them outlived its fixes. */
  cut?: { heading: string; problem: string }[];
  /** Every statement of fact with its source, checked before the first reading. */
  facts?: FactState;
  /** D-268: parts of the whole reading already answered (and paid for) while another part failed: first slide -> answer. */
  read?: Record<string, { issues: GateIssue[]; summary: string; scores: Record<string, number>; model: string }>;
  /** How many times pictures were sent back; after GATE_PICTURE_ROUNDS a wrong picture holds the draft. */
  pictureRounds?: number;
  /** Maximum two targeted editorial passes across text, pictures and final rendered pages. */
  qualityFixCycles?: number;
  /** Actual content editor models, not the configured route labels. */
  editorModels?: string[];
  /** Roles whose main model failed: the reserve model works. */
  fallback?: ("review" | "editor")[];
  /** A ready lesson is being repaired: its old version comes back if the repair does not succeed. */
  repair?: true;
  /** A repair: the slides as they were before it (a repair that changes nothing makes nothing anew). */
  untouched?: string;
  /** The narration the reviewer accepted or audited (see narrationHash). */
  hash?: string;
  /** When these checks began. */
  since?: string;
  /** The parent accepted the remaining small remarks as they are. */
  accepted?: string;
}

/** Legacy decision constants for historical records; new release decisions use QUALITY_FIX_CYCLES. */
export const GATE_FIXES = 2;
export const GATE_SLIDE_FIXES = 3;
/** A wrong picture is made once more at once (redrawPicture); if that did not help, the editor orders another one
 * this many times, then the draft is held. */
export const GATE_PICTURE_ROUNDS = 1;
/** Legacy round counter used in historical gate helpers and display. */
export const GATE_MAX_ROUNDS = 10;
/** A lesson that would lose more than this share of its slides is not the same lesson any more. */
export const GATE_CUT_SHARE = 0.25;
export const GATE_KEEP_ROUNDS = 14;
/** One text correction plus at most one later correction; no automatic third pass. */
export const QUALITY_FIX_CYCLES = 2;
export const HELD_PREFIX = "Урок не пройшов перевірку рецензента";

export const newGate = (status: ReleaseGate["status"] = "check", old?: Pick<ReleaseGate, "rounds" | "editorModels"> | null): ReleaseGate => ({ status, round: 0, rounds: old?.rounds ?? [], ...(old?.editorModels?.length ? { editorModels: old.editorModels } : {}) });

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
    // A picture taken off on purpose is not missing.
    return [{ slide, severity: target && !(target.pictureOff && issue.where === "picture") ? issue.severity : "minor" as const, where: issue.where, problem: issue.problem.trim().slice(0, 500), fix: issue.fix.trim().slice(0, 700) }];
    // A 51-slide lesson with one known remark a slide filled the old limit of 60, and new critical ones were lost.
  }).sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical")).slice(0, 200);
}

export const criticalOf = (issues: readonly GateIssue[]) => issues.filter(issue => issue.severity === "critical");
export const lowScores = (scores: Record<string, number>) => GATE_CRITERIA.filter(key => (scores[key] ?? 5) < (key === "facts" || key === "safety" ? 4 : 3));

/** Does this round stop the lesson? D-268: only a named mistake does. A low score alone is an opinion, and it
 * sent lessons round again without saying what to correct. */
export const roundBlocks = (round: Pick<GateRound, "issues">) => criticalOf(round.issues).length > 0;

export const lastRound = (gate: Pick<ReleaseGate, "rounds"> | null | undefined) => gate?.rounds.at(-1);

export interface GateDecision {
  action: "pass" | "fix" | "hold";
  /** Remarks for the editor. */
  fix: GateIssue[];
  /** Slides whose picture is taken off by code: it could not be made right. */
  dropPictures: number[];
  /** Slides that leave the lesson. */
  cut: number[];
  /** The remarks as they stand after the decision. */
  issues: GateIssue[];
}

const slidesOf = (issues: readonly GateIssue[]) => [...new Set(issues.map(issue => issue.slide))].sort((a, b) => a - b);

/**
 * Legacy decision rules (not used in the new release workflow). `unsolved`: slides whose earlier remark is still there. `together`: slides
 * that make no sense without the one being taken out (the answer to a removed question). The author's text
 * and the title slide are never taken out: a remark that outlives its fixes there waits as a small one.
 */
export function afterCheck(gate: ReleaseGate, round: GateRound, plan: Pick<LessonSlidePlan, "slides">, unsolved: readonly number[] = [], together: readonly number[] = []): GateDecision {
  const none = { fix: [], dropPictures: [], cut: [], issues: round.issues };
  const tries = (n: number) => gate.tries?.[n] ?? 0;
  const spent = (n: number) => gate.round >= GATE_MAX_ROUNDS || (tries(n) >= GATE_FIXES && unsolved.includes(n)) || tries(n) >= GATE_SLIDE_FIXES;
  const critical = criticalOf(round.issues);
  if (!critical.length) return { action: "pass", ...none };
  const fixed = (n: number) => { const slide = plan.slides[n - 1]; return !slide || !!slide.cover || !!slide.outro || !!slide.reading; };
  const over = slidesOf(critical).filter(spent);
  // Only the picture is wrong: the slide stays without it, and the words are read once more.
  const dropPictures = over.filter(n => !fixed(n) && !plan.slides[n - 1]!.pictureOff && critical.every(issue => issue.slide !== n || issue.where === "picture"));
  const removed = over.filter(n => !fixed(n) && !dropPictures.includes(n));
  const cut = removed.length ? [...new Set([...removed, ...together.filter(n => !fixed(n))])].sort((a, b) => a - b) : [];
  const content = plan.slides.filter(slide => !slide.cover && !slide.outro).length;
  if (cut.length + (gate.cut?.length ?? 0) > Math.max(2, Math.floor(content * GATE_CUT_SHARE)) || cut.length >= content) return { action: "hold", ...none };
  const issues = round.issues.map(issue => issue.severity === "critical" && over.includes(issue.slide) && fixed(issue.slide) ? { ...issue, severity: "minor" as const } : issue);
  const left = criticalOf(issues).filter(issue => !cut.includes(issue.slide));
  // The editor is on these slides anyway: their small remarks go along. Slides with small ones only wait for the parent.
  const touched = new Set(left.map(issue => issue.slide));
  return { action: left.length ? "fix" : "pass", fix: left.length ? issues.filter(issue => touched.has(issue.slide)) : [], dropPictures, cut, issues };
}

/** Takes slides out of the plan; every slide number the gate still needs moves with them. */
export function cutSlides<P extends Pick<LessonSlidePlan, "slides">>(plan: P, gate: ReleaseGate, issues: GateIssue[], numbers: readonly number[]) {
  if (!numbers.length) return { plan, gate, issues };
  const move = (n: number) => n - numbers.filter(m => m < n).length;
  const kept = <T extends { slide: number }>(list: T[]) => list.filter(item => !numbers.includes(item.slide)).map(item => ({ ...item, slide: move(item.slide) }));
  return {
    plan: { ...plan, slides: plan.slides.filter((_, i) => !numbers.includes(i + 1)) },
    gate: {
      ...gate,
      tries: Object.fromEntries(Object.entries(gate.tries ?? {}).filter(([n]) => !numbers.includes(Number(n))).map(([n, count]) => [move(Number(n)), count])),
      cut: [...(gate.cut ?? []), ...numbers.map(n => ({ heading: plan.slides[n - 1]!.heading.slice(0, 160), problem: criticalOf(issues).find(issue => issue.slide === n)?.problem ?? "Слайд пояснював те, що прибрано." }))],
    },
    issues: kept(issues),
  };
}

export function withRound(gate: ReleaseGate, round: GateRound): ReleaseGate {
  return { ...gate, rounds: [...gate.rounds, round].slice(-GATE_KEEP_ROUNDS) };
}

/** Hands the remarks to the editor. */
export function startFix(gate: ReleaseGate, issues: GateIssue[]): ReleaseGate {
  return { ...gate, status: "fix", fixing: issues, scope: undefined, todo: slidesOf(issues).filter(n => n >= 1) };
}

/** One bounded pass over named slides. Exhaustion is a hold, never a verdict or a missing slide. */
export function boundedFix(gate: ReleaseGate, issues: GateIssue[]): ReleaseGate {
  if ((gate.qualityFixCycles ?? 0) >= QUALITY_FIX_CYCLES) return { ...gate, status: "held", hash: undefined, todo: undefined, fixing: undefined };
  return startFix({ ...gate, qualityFixCycles: (gate.qualityFixCycles ?? 0) + 1 }, issues);
}

/** No critical remark may be downgraded or removed when a targeted recheck still fails. */
export function boundedTextGate(gate: ReleaseGate, counted: ReleaseGate, round: GateRound): ReleaseGate {
  const seen = withRound(counted, round);
  const critical = criticalOf(round.issues);
  if (!critical.length) return { ...seen, status: "pictures" };
  if (gate.scope?.length && gate.fixing?.length) return { ...seen, status: "held", hash: undefined };
  const touched = new Set(critical.map(issue => issue.slide));
  return boundedFix(seen, round.issues.filter(issue => touched.has(issue.slide)));
}

/** «Доопрацювати ще раз» on a held lesson: only a deliberate new repair resets the pass allowance. */
export function resumeGate(gate: ReleaseGate): ReleaseGate {
  const reset: ReleaseGate = { ...gate, status: "check", round: 0, pictureRounds: 0, early: undefined, tries: undefined, scope: undefined, todo: undefined, fixing: undefined, fallback: undefined, facts: undefined, read: undefined, since: undefined, hash: undefined, accepted: undefined, qualityFixCycles: 0 };
  const known = criticalOf(lastRound(gate)?.issues ?? []);
  return known.length ? boundedFix(reset, known) : reset;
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
    rounds: gate.rounds, blocked: !waived && (gate.status === "held" || roundBlocks(last)), outdated,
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

/** The words on some slides changed after the check: only those are read again. Where the lesson is only
 * laid out anew, its verdict is dropped and the check comes before YouTube. */
export function afterScreenChange(gate: ReleaseGate, changed: number[], layoutOnly = false): ReleaseGate {
  if (gate.status !== "passed" && gate.status !== "audit") return gate;
  if (layoutOnly || gate.status === "audit") return { ...gate, hash: undefined };
  // The shortening is a new change: these slides get one more fix, whatever was spent on them before.
  const tries = Object.fromEntries(Object.entries(gate.tries ?? {}).map(([n, count]) => [n, changed.includes(Number(n)) ? Math.min(count, 1) : count]));
  return { ...gate, status: "check", hash: undefined, fixing: undefined, todo: undefined, scope: changed, tries, round: Math.min(gate.round, GATE_MAX_ROUNDS - 3) };
}

/** D-266: how many times the finished slides may send a lesson back. */
export const EYE_ROUNDS = 1;
/** The finished slides were looked at: a critical error stays critical, even after the last allowed pass. */
export function afterFinishedLook(gate: ReleaseGate, found: readonly { slide: number; problem: string; fix: string }[], plan: Pick<LessonSlidePlan, "slides">, again: boolean): ReleaseGate {
  const issues = gateIssues({ issues: found.map(({ slide, problem, fix }) => ({ slide, problem, fix, where: "screen" as const, severity: "critical" as const })) }, plan)
    .filter(issue => plan.slides[issue.slide - 1]);
  if (!issues.length) return gate;
  const last = lastRound(gate);
  const round: GateRound = { round: gate.round, stage: "text", scope: slidesOf(issues), issues: [...(gateView({ ...gate, accepted: undefined })?.minor ?? []), ...issues], summary: "Перевірка готових слайдів: що видно на екрані.", scores: last?.scores ?? {}, model: "slide_check", at: new Date().toISOString() };
  const seen = withRound(gate, round);
  if (!again) return { ...seen, status: "held", hash: undefined, todo: undefined, fixing: undefined };
  const tries = Object.fromEntries(Object.entries(gate.tries ?? {}).map(([n, count]) => [n, round.scope!.includes(Number(n)) ? Math.min(count, 1) : count]));
  return boundedFix({ ...seen, hash: undefined, tries }, issues);
}

export function heldText(gate: ReleaseGate) {
  const left = criticalOf(lastRound(gate)?.issues ?? []).length;
  return `${HELD_PREFIX}: залишилися критичні зауваження або перевірку неможливо завершити${left ? ` (критичних зауважень: ${left})` : ""}. Готові матеріали збережено; погіршувати зміст або продовжувати платні виправлення автоматично не будемо.`;
}
export const isHeldDeck = (error: string | null | undefined) => (error ?? "").startsWith(HELD_PREFIX);
