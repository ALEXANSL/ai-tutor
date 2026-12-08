import { z } from "zod";

/**
 * D-150 (Alex 2026-12-03): the YouTube channel is a public, free way to share lessons with
 * other children, so every lesson passes an independent quality check before upload. Pure
 * rules (no I/O) so they are unit-tested: what the reviewer answers and what happens next.
 */
export const QUALITY_CRITERIA = ["facts", "age", "safety", "clarity", "visuals"] as const;
export const QUALITY_LABELS: Record<(typeof QUALITY_CRITERIA)[number], string> = {
  facts: "Факти", age: "Вік", safety: "Безпека", clarity: "Ясність", visuals: "Картинки",
};

export const lessonQualitySchema = z.object({
  scores: z.object({ facts: z.number(), age: z.number(), safety: z.number(), clarity: z.number(), visuals: z.number() }),
  summary: z.string(),
  issues: z.array(z.object({
    slide: z.number(),
    severity: z.enum(["critical", "minor"]),
    where: z.enum(["narration", "screen", "picture"]),
    problem: z.string(),
    fixedNarration: z.string(),
  })),
});
export type LessonQuality = z.infer<typeof lessonQualitySchema>;

/** At most this many slides are re-voiced by one automatic fix; more means the lesson needs a remake. */
export const MAX_AUTO_FIX_SLIDES = 8;
/** One automatic fix per video; a lesson that still fails waits for the parent. */
export const MAX_AUTO_FIXES = 1;

export type QualityDecision =
  | { action: "publish" }
  | { action: "fix"; fixes: { index: number; narration: string }[] }
  | { action: "hold"; reasons: string[] };

/** What the check means: upload, re-voice the wrong slides and check again, or wait for the parent. */
export function qualityDecision(q: LessonQuality, slideCount: number, autoFixes: number): QualityDecision {
  const critical = q.issues.filter(i => i.severity === "critical");
  const s = q.scores;
  const low = QUALITY_CRITERIA.filter(k => s[k] <= 2);
  if (!critical.length && s.facts >= 4 && s.safety >= 4 && !low.length) return { action: "publish" };
  const fixes = critical.flatMap(i => {
    const index = Math.round(i.slide) - 1;
    const narration = i.fixedNarration.trim();
    return i.where === "narration" && narration && index >= 0 && index < slideCount ? [{ index, narration }] : [];
  });
  const unique = [...new Map(fixes.map(f => [f.index, f])).values()];
  const allFixable = critical.length > 0 && unique.length === new Set(critical.map(i => Math.round(i.slide))).size
    && critical.every(i => i.where === "narration");
  // Low scores with no concrete critical fix cannot be repaired by re-voicing.
  const scoresOk = s.safety >= 3 && !low.length;
  if (allFixable && scoresOk && unique.length <= MAX_AUTO_FIX_SLIDES && autoFixes < MAX_AUTO_FIXES) return { action: "fix", fixes: unique };
  const reasons = critical.map(i => `Слайд ${Math.round(i.slide)}: ${i.problem}`);
  for (const k of QUALITY_CRITERIA) if (s[k] < (k === "facts" || k === "safety" ? 4 : 3)) reasons.push(`${QUALITY_LABELS[k]}: оцінка ${s[k]} з 5`);
  return { action: "hold", reasons: reasons.length ? reasons.slice(0, 8) : [q.summary] };
}

/** D-172 (2026-12-08): a lesson whose pictures were not drawn (an image service out of money or a
 * retired model) is not uploaded: on the teen-development deck 20 of 50 slides went out bare.
 * Counts the slides that planned a picture and have none; the cover never has one. */
export function missingPictures(slides: { cover?: true; visualType?: string; visual?: { kind: string; path?: string } }[]) {
  const planned = slides.filter(s => !s.cover && s.visualType && s.visualType !== "none");
  const missing = planned.filter(s => !s.visual?.path).length;
  return { planned: planned.length, missing, hold: missing > Math.max(2, Math.floor(planned.length * 0.15)) };
}
