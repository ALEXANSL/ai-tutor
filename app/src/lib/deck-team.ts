import { z } from "zod";
import type { StoredResearch } from "./quality";
import { outlineSchema, type SlideExample } from "./lesson-slide-plan";

/**
 * ADR-052: the lesson team that writes a narrated deck. Each role is one model
 * call; its answer is saved on the deck so a failed step resumes where it stopped.
 * Schemas use only required fields (OpenAI strict JSON schema and Claude
 * structured output both accept them).
 */
export const DECK_TEAM_ROLES = ["analyst", "research", "council", "teacher", "art", "review", "editor"] as const;
export type DeckTeamRole = (typeof DECK_TEAM_ROLES)[number];

export const factSheetSchema = z.object({
  subject: z.string(),
  topic: z.string(),
  textbookGoals: z.array(z.string()),
  keyFacts: z.array(z.object({ fact: z.string(), evidence: z.string() })),
  terms: z.array(z.object({ term: z.string(), meaning: z.string() })),
  people: z.array(z.object({ name: z.string(), who: z.string() })),
  places: z.array(z.object({ name: z.string(), why: z.string() })),
  dates: z.array(z.object({ when: z.string(), what: z.string() })),
  quotes: z.array(z.string()),
  doubts: z.array(z.string()),
  /** D-158: where each passage of the literary work starts and ends in the material (the code copies it verbatim). */
  readings: z.array(z.object({ title: z.string(), startsWith: z.string(), endsWith: z.string(), scene: z.string() })),
});
export type FactSheet = z.infer<typeof factSheetSchema>;

export const teachingBriefSchema = z.object({
  goals: z.object({ know: z.array(z.string()), understand: z.array(z.string()), able: z.array(z.string()) }),
  bigIdeas: z.array(z.string()),
  misconceptions: z.array(z.object({ belief: z.string(), correction: z.string() })),
  hook: z.string(),
  /** D-176: 2–3 short «ти дізнаєшся: …» items for the title slide (briefs saved earlier have none). */
  promise: z.array(z.string()),
  associations: z.array(z.object({ idea: z.string(), fromChildLife: z.string() })),
  emotionalArc: z.string(),
  ageNotes: z.string(),
  expertNotes: z.string(),
  /** D-268: `mustShow` is the exact picture order: the 1–4 things that must be seen on this slide. */
  slidePlan: z.array(z.object({ purpose: z.string(), idea: z.string(), image: z.string(), mustShow: z.array(z.string()) })),
  checkQuestions: z.array(z.object({ question: z.string(), answer: z.string() })),
});
type PlannedSlide = z.infer<typeof teachingBriefSchema>["slidePlan"][number];
export type TeachingBrief = Omit<z.infer<typeof teachingBriefSchema>, "promise" | "slidePlan"> & { promise?: string[]; slidePlan: (Omit<PlannedSlide, "mustShow"> & { mustShow?: string[] })[] };
/** D-268: the council adds slides for the terms its plan left out, or says why one does not belong to this topic. */
export const planGapsSchema = z.object({
  insert: z.array(teachingBriefSchema.shape.slidePlan.element.extend({ after: z.number() })),
  offTopic: z.array(z.string()),
});

/** D-147: `screen` is what the child sees while the voice speaks (one picture or one code-drawn
 * graphic); the narration may point only at what `screen` holds, so voice and picture agree. */
/** D-195: `example` is the real code or sentence the slide shows (drawn by code, read by the child). */
/** D-267 (Alex 2027-01-01: «якщо сказано що потрібна ілюстрація, то вона створена чи знайдена з першого разу»):
 * the author orders the picture in the same answer as the words, so the voice never speaks of what another
 * model did not draw. `screen` comes first: what the child sees is decided before the voice is written. */
export const scriptSchema = z.object({ slides: z.array(z.object({ screen: z.string(), mustShow: z.array(z.string()) }).extend(outlineSchema.shape.slides.element.shape)) });
export type DeckScript = z.infer<typeof scriptSchema>;

export const REVIEW_CRITERIA = ["facts", "coverage", "age", "pedagogy", "voice", "visuals"] as const;
export const REVIEW_LABELS: Record<(typeof REVIEW_CRITERIA)[number], string> = {
  facts: "Факти", coverage: "Повнота теми", age: "Вік і тон", pedagogy: "Методика", voice: "Живий голос", visuals: "Картинки",
};
export const deckReviewSchema = z.object({
  verdict: z.enum(["ok", "revise"]),
  scores: z.object({ facts: z.number(), coverage: z.number(), age: z.number(), pedagogy: z.number(), voice: z.number(), visuals: z.number() }),
  summary: z.string(),
  fixes: z.array(z.object({ slide: z.number(), problem: z.string(), fix: z.string() })),
});
export type DeckReview = z.infer<typeof deckReviewSchema>;

/** A score of 3 or less on any criterion, or listed fixes, sends the deck to the editor once.
 * D-203: a course module is stricter: anything below 5 goes to the editor too. */
export function needsEditing(review: DeckReview, strict = false) {
  return review.verdict === "revise" || review.fixes.length > 0 || REVIEW_CRITERIA.some(key => review.scores[key] <= (strict ? 4 : 3));
}

export interface DeckTeamState {
  factSheet?: FactSheet;
  /** D-175: request analysis + online research with sources; `skipped` when it was off or failed (the deck goes on). */
  research?: StoredResearch | { skipped: string };
  brief?: TeachingBrief;
  /** D-268: terms of the topic the plan left out; the council adds them once, then the author starts. */
  gaps?: { term: string; meaning: string }[];
  script?: { slides: NonNullable<DeckTeamState["scriptParts"]>[number] };
  /** D-145: the teacher writes a long deck in parts; `script` is set once all parts exist. */
  scriptParts?: (Pick<DeckScript["slides"][number], "heading" | "takeaway" | "screen" | "narration"> & { example?: SlideExample; visualType?: string; board?: { note: string; tex: string }[]; figure?: string })[][];
  /** D-267: what the program found in the last part; the author puts it right once, in the same conversation. */
  redo?: { slide: number; problem: string; fix: string }[];
  /** New lessons and course modules are read once, by the release reviewer; news and legacy paths differ. */
  single?: boolean;
  /** D-267: when the work on this lesson began: everything it costs is counted from here. */
  since?: string;
  /** D-145: slides the editor has already returned, part by part. */
  editedParts?: unknown[][];
  /** Script plus the art director's visuals, before review. */
  draft?: { slides: unknown[] };
  review?: DeckReview;
  edited?: boolean;
  /** D-158: passages of the literary work, copied verbatim from the material, read in full. */
  readings?: { title: string; scene: string; text: string }[];
  /** D-158: which script slides hold the author's text (never edited by a model). */
  verbatim?: boolean[];
  /** Roles whose primary model failed; the next attempt uses the role's reserve model. */
  fallback?: DeckTeamRole[];
  /** D-175: the second review round after the editor (on by default; settings «Глибока перевірка»). */
  recheck?: boolean;
  /** D-203: a course module: stricter review (score 4 also goes to the editor) and always a second round. */
  strict?: boolean;
  /** D-175: the review round whose fixes the editor works on (missing = the first). */
  round?: number;
  /** D-264: at most this many review rounds (missing = 2). A module for adults is reviewed until it is clean. */
  maxRounds?: number;
  /** D-175: every review round, for the short report on the deck page. */
  rounds?: { round: number; verdict: DeckReview["verdict"]; scores: DeckReview["scores"]; summary: string; fixes: number }[];
  /** D-175: what the second review still found serious after both rounds — shown to Alex. */
  forAlex?: DeckReview["fixes"];
  /** D-180: the editor already had its extra pass for numbers that code found wrong. */
  numbersFixed?: boolean;
  /** All actual content writer models across parts and repairs (provider/model). */
  writerModels?: string[];
  /** Model that actually answered for each finished role ("provider/model"). */
  models?: Partial<Record<DeckTeamRole, string>>;
}

export const DECK_TEAM_STAGE: Record<DeckTeamRole, string> = {
  analyst: "Аналітик джерел складає паспорт фактів уроку.",
  research: "Дослідник шукає в інтернеті найкращі методики й перевіряє факти.",
  council: "Педагогічна рада (методист, предметник, психолог) продумує урок.",
  teacher: "Автор пише слайди й одразу замовляє до них ілюстрації.",
  art: "Художній директор добирає карти, фото й ілюстрації.",
  review: "Незалежний рецензент перевіряє факти, вік і методику.",
  editor: "Редактор виправляє зауваження рецензента.",
};

/** D-264: review rounds of a course module for adults. */
export const ADULT_MODULE_ROUNDS = 4;

/** After the editor: does the reviewer look again? Always once; an adult module again while the last review was serious. */
export function reviewDueAfterEdit(team: Pick<DeckTeamState, "recheck" | "round" | "maxRounds" | "review">) {
  if (!team.recheck) return false;
  const round = team.round ?? 1;
  if (round < 2) return true;
  return round < (team.maxRounds ?? 2) && !!team.review && seriousReview(team.review);
}
export const seriousReview = (review: DeckReview) => review.verdict === "revise" || REVIEW_CRITERIA.some(key => review.scores[key] <= 3);

/** The next role to run, or undefined when the plan is ready. */
export function nextTeamRole(team: DeckTeamState | undefined): DeckTeamRole | undefined {
  if (!team?.factSheet) return "analyst";
  if (!team.research && !team.brief) return "research";
  if (!team.brief || team.gaps?.length) return "council";
  if (!team.script) return "teacher";
  if (!team.draft) return "art";
  if (!team.review && team.single) return undefined;
  if (!team.review) return "review";
  if (!team.edited && needsEditing(team.review, team.strict)) return "editor";
  // D-175: after the editor, the reviewer looks once more (round 2) unless that was switched off.
  if (team.edited && reviewDueAfterEdit(team)) return "review";
  return undefined;
}
