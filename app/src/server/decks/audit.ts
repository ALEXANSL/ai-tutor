import "server-only";
import { z } from "zod";
import type { NarratedDeck } from "@/lib/narrated-deck";
import type { LessonSlidePlan } from "@/lib/lesson-slide-plan";
import { gateView, narrationHash, newGate, withRound, type GateIssue, type ReleaseGate } from "@/lib/release-gate";
import { cleanReadingSlides } from "@/lib/service-text";
import { registerJobHandler, runJobs } from "@/server/jobs/runner";
import { createServiceClient } from "@/server/supabase/clients";
import { ProviderError } from "@/server/ai/types";
import { loadDeckWork, saveDeckBackup } from "./backup";
import { scheduleDeck } from "./lesson-deck";
import { lookAtSlide } from "./look";
import { hasCheckedPicture, planKey, reviewSlides } from "./release-gate";
import { deckRetry } from "./retry";
import { DECK_TYPE, getDeck, updateDeck } from "./store";
import { checkLessonQuality } from "@/server/youtube/quality";

/**
 * D-265 (Alex 2026-12-30: «Всі уроки які підготували потрібно перевіряти, в тому числі ті які вже
 * викладено»): a check of a ready lesson. Nothing on the lesson changes and nothing is drawn or voiced;
 * the remarks appear on its page, and critical ones keep it off YouTube until they are fixed.
 */
export const AUDIT_TYPE = "presentation.audit";
const LOOKS = 6;

/** The plan with the words the voice really says (a slide fixed after the plan was made keeps its fix). */
export function spokenPlan(deck: NarratedDeck): LessonSlidePlan | undefined {
  const plan = deck.generated?.plan;
  if (!plan || !deck.slides.length || plan.slides.length !== deck.slides.length) return plan;
  return { slides: plan.slides.map((slide, i) => deck.slides[i]!.narration && deck.slides[i]!.narration !== slide.narration ? { ...slide, narration: deck.slides[i]!.narration } : slide) };
}

/** True when the lesson already has a verdict for exactly the words it has now. */
export const audited = (deck: NarratedDeck) => !!deck.gate?.hash && deck.gate.hash === narrationHash(deck.slides) && deck.gate.rounds.length > 0;

/** One step of a check: a few pictures are looked at, or the reviewer reads the lesson. */
export async function auditStep(family: string, id: string, deck: NarratedDeck, context: { subject: string | null; grade: number | null } = { subject: null, grade: null }): Promise<{ done: boolean }> {
  if (deck.state !== "ready" || !deck.slides.length || deck.digest || audited(deck)) return { done: true };
  const plan = spokenPlan(deck);
  const gate: ReleaseGate = newGate("audit", deck.gate);
  const at = new Date().toISOString();
  if (!plan || plan.slides.length !== deck.slides.length) {
    // The parent's own PowerPoint: the app knows only what the voice says about it.
    const { quality, model } = await checkLessonQuality(family, id, deck, context);
    const issues: GateIssue[] = quality.issues.filter(issue => issue.where === "narration" && issue.problem.trim())
      .map(issue => ({ slide: Math.round(issue.slide), severity: issue.severity, where: issue.where, problem: issue.problem.slice(0, 500), fix: issue.fixedNarration.slice(0, 700) }));
    await updateDeck(family, id, deck, { gate: { ...withRound(gate, { round: 1, stage: "text", issues, summary: quality.summary.slice(0, 700), scores: quality.scores, model, at }), round: 1, hash: narrationHash(deck.slides) } });
    return { done: true };
  }
  const unseen = plan.slides.flatMap((slide, i) => hasCheckedPicture(slide) && slide.seen === undefined ? [i] : []).slice(0, LOOKS);
  if (unseen.length) {
    const looked = await Promise.all(unseen.map(i => lookAtSlide(family, id, deck.title, plan.slides[i]!)));
    const slides = [...plan.slides];
    unseen.forEach((index, n) => { slides[index] = { ...looked[n]!, seen: looked[n]!.seen ?? "" }; });
    await updateDeck(family, id, deck, { generated: { ...deck.generated!, plan: { slides } } });
    return { done: false };
  }
  const round = await reviewSlides({ family, id, deck, plan, stage: "text", round: 1 });
  await updateDeck(family, id, deck, { gate: { ...withRound(gate, round), round: 1, hash: narrationHash(deck.slides) } });
  return { done: true };
}

/**
 * «Виправити» on a ready lesson: the ready version is kept aside, the editor works on the chosen
 * remarks, and only changed slides get a new picture or voice. What cannot be made right in two fixes
 * leaves the lesson. The old version comes back only if a quarter of the slides would have to go.
 */
export async function startRepair(family: string, id: string, deck: NarratedDeck, chosen: GateIssue[]) {
  const spoken = spokenPlan(deck);
  if (deck.state !== "ready" || !deck.generated || !spoken || spoken.slides.length !== deck.slides.length) throw new Error("Виправити зауваження можна лише в готовому уроці, створеному в Майстерні.");
  await saveDeckBackup(family, id, deck);
  // An earlier repair of this very lesson that ran out of its limit: its corrected slides are taken, not paid for again.
  const work = await loadDeckWork(family, id), kept = work?.from === planKey(spoken) ? work : undefined;
  if (kept?.issues.length) chosen = kept.issues;
  const cleaned = cleanReadingSlides(kept?.slides ?? spoken.slides);
  // A picture whose content is unknown is looked at again; the rest keep what is known about them.
  // D-265: photos could not be downloaded for a while, and AI pictures stood in for real objects: they are looked for again.
  const slides = cleaned.map(slide => slide.visualType === "photo" && slide.visual?.kind === "ai" && slide.photoQuery?.trim() ? { ...slide, visual: undefined, looked: undefined, seen: undefined, doubt: undefined, pictureOk: undefined }
    : hasCheckedPicture(slide) && !slide.seen ? { ...slide, looked: undefined } : slide);
  const plan = { slides };
  // Slide numbers move when a repeated passage disappears: then the reviewer reads the lesson first.
  const same = cleaned.length === (kept?.slides ?? spoken.slides).length && (audited(deck) || !!kept);
  // An older check read a long lesson in one go and missed things: then it is read once more, in parts,
  // together with the chosen remarks. Otherwise the editor starts at once.
  const known = !!deck.gate?.facts?.done && (deck.gate.status !== "audit" || deck.gate.rounds.at(-1)?.deep);
  const base: ReleaseGate = { ...newGate("check", deck.gate), repair: true, untouched: planKey(spoken) };
  const todo = [...new Set(chosen.map(issue => issue.slide))].filter(n => n >= 1 && n <= slides.length).sort((a, b) => a - b);
  return updateDeck(family, id, deck, {
    state: "processing", error: "", retry: null, slides: [], video: null, autoRecovery: undefined,
    generated: { ...deck.generated, plan, pptxReady: false, layoutOnly: undefined, layoutChecked: undefined, slideCheck: undefined, checkRound: undefined },
    gate: same && todo.length ? known && deck.gate?.status !== "held" ? { ...base, facts: deck.gate!.facts, status: "fix", fixing: chosen, todo } : { ...base, fixing: chosen } : base,
  });
}

/** A lesson under repair is not shown to the child, so only a few are repaired at the same time. */
export const REPAIRS_AT_ONCE = 3;

/** Repairs queued together run side by side in one pass: each counts only after the one before it is saved. */
let turn: Promise<unknown> = Promise.resolve();

/**
 * One lesson of a repair the parent approved for many lessons at once: the same as pressing
 * «Виправити зауваження» on its page. Only a verdict for the lesson's present words is acted on.
 */
export function repairStep(family: string, id: string, deck: NarratedDeck): Promise<"wait" | "started" | "nothing"> {
  const mine = turn.then(() => repairNow(family, id, deck));
  turn = mine.catch(() => undefined);
  return mine;
}

async function repairNow(family: string, id: string, deck: NarratedDeck): Promise<"wait" | "started" | "nothing"> {
  const view = gateView(deck.gate, narrationHash(deck.slides));
  if (deck.state !== "ready" || deck.gate?.status !== "audit" || !view?.blocked || view.outdated) return "nothing";
  const { count, error } = await createServiceClient().from("jobs").select("id", { count: "exact", head: true })
    .eq("family_id", family).eq("type", DECK_TYPE).eq("payload->>state", "processing");
  if (error) throw new Error("Unable to count lessons in preparation.");
  if ((count ?? 0) >= REPAIRS_AT_ONCE) return "wait";
  await startRepair(family, id, deck, view.critical);
  await scheduleDeck(family, id);
  return "started";
}

export function registerAuditJobs() {
  registerJobHandler(AUDIT_TYPE, {
    async run(job, ctx) {
      const id = z.string().uuid().parse(job.payload.deckId);
      try {
        // A check takes a minute or two: it is not started at the very end of a worker's time.
        if (ctx.deadline - Date.now() < 130_000) return { requeue: true, delaySeconds: 60 };
        const deck = await getDeck(job.family_id, id);
        // A lesson in preparation has its own gate.
        if (!deck || (deck.state === "processing" && deck.gate)) return;
        // One that is being rebuilt or uploaded right now is checked a little later.
        if (deck.state === "processing" || deck.video?.state === "pending" || deck.youtube?.state === "pending") return { requeue: true, delaySeconds: 900 };
        if (job.payload.repair === true) return await repairStep(job.family_id, id, deck) === "wait" ? { requeue: true, delaySeconds: 600, resetAttempts: true } : undefined;
        return (await auditStep(job.family_id, id, deck)).done ? undefined : { requeue: true, resetAttempts: true };
      } catch (error) {
        const policy = deckRetry(error, 2);
        if (policy && (error instanceof ProviderError ? error.code === "quota" : true)) return { requeue: true, delaySeconds: policy.seconds };
        throw error;
      }
    },
  });
}

const PARALLEL = 4;

/**
 * Queued checks go on in the supervisor's five-minute pass, a few at a time: nobody keeps a page open
 * for them, and the daily job sweep alone would need weeks for the whole library.
 */
export async function drainAudits(deadline: number): Promise<number> {
  const now = new Date().toISOString();
  const { data, error } = await createServiceClient().from("jobs").select("id,family_id,dedupe_key").eq("type", AUDIT_TYPE)
    .or(`and(status.eq.queued,run_after.lte.${now}),and(status.eq.running,locked_until.lt.${now})`)
    .order("run_after").limit(PARALLEL * 3).returns<{ id: string; family_id: string; dedupe_key: string | null }[]>();
  if (error) throw new Error("Unable to read lesson checks.");
  const queue = (data ?? []).filter(row => row.dedupe_key);
  let done = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    // The handler itself refuses to start a check with too little time left.
    while (queue.length && deadline - Date.now() > 135_000) {
      const row = queue.shift()!;
      const { processed } = await runJobs({ budgetMs: deadline - Date.now(), target: { familyId: row.family_id, type: AUDIT_TYPE, dedupeKey: row.dedupe_key!, jobId: row.id } });
      done += processed;
    }
  }));
  return done;
}
