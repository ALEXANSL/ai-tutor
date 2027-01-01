import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";

/** The slides of a plan as a short list, so the team sees which slide a remark means. */
export const deckOutline = (plan: NonNullable<NarratedDeck["generated"]>["plan"]) => plan?.slides.map((slide, index) =>
  `${index + 1}. ${slide.heading.slice(0, 150)} — ${slide.takeaway.slice(0, 180)}`).join("\n").slice(0, 11000);

/**
 * D-264: a remark to a course module in work. The facts and the research are kept (already paid for);
 * everything written after them starts again with all the remarks so far.
 */
export function remarkedDeckPatch(generated: NonNullable<NarratedDeck["generated"]>, remark: string): Partial<NarratedDeck> {
  const { factSheet, readings, research, recheck, strict, maxRounds, single, models } = generated.team ?? {};
  const notes = [generated.revisionNotes, remark].filter(Boolean).join("\n\n");
  const outline = deckOutline(generated.plan) ?? generated.previousOutline;
  return {
    error: "", retry: null, gate: null, slides: [], video: null, voice: undefined,
    generated: {
      href: generated.href, wishes: generated.wishes, source: generated.source, standaloneCourse: generated.standaloneCourse,
      ...(generated.course ? { course: generated.course } : {}), ...(generated.math ? { math: generated.math } : {}),
      revisionNotes: notes.slice(-6000), ...(outline ? { previousOutline: outline } : {}),
      ...(factSheet ? { team: { factSheet, readings, research, recheck, strict, maxRounds, single, since: new Date().toISOString(), models } } : {}),
    },
  };
}
