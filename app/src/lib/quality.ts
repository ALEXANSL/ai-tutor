import { z } from "zod";

/**
 * D-175 (Alex 2026-12-08, "як Джарвіс"): the shared quality layer of every generator — decks,
 * courses, scenario series, YouTube texts. Before the work: a request analysis with online research
 * (what is a must, what is nice, what waits; how the best programmes teach it; verified facts with
 * sources). After the work: an independent reviewer checks the result against the request, Alex's
 * rules and the facts, the author fixes it, and Alex only reads a short report when something is
 * left. Pure schemas and rules, unit-tested; schemas use only required fields (OpenAI strict JSON
 * schema and Claude structured output both accept them).
 */

export const QUALITY_KINDS = ["lesson", "course", "scenario", "youtube", "adult_course"] as const;
export type QualityKind = (typeof QUALITY_KINDS)[number];

/** Which sections of prompts/owner_rules.md each kind of work reads (after `common`). */
export const RULE_SECTIONS: Record<QualityKind, string[]> = {
  lesson: ["lessons", "visuals"],
  course: ["courses", "lessons", "visuals"],
  scenario: ["scenarios", "visuals"],
  youtube: ["youtube", "lessons"],
  // D-222: an adult course module never reads the school-lesson rules (textbook, literature passages).
  adult_course: ["courses", "visuals"],
};

/** The analysis of a request before the work starts. Field names match the scenario series brief
 * (summary / must / nice / later / facts / doubtful), so one editable form fits both. */
export const researchBriefSchema = z.object({
  summary: z.string(),
  audience: z.string(),
  format: z.string(),
  must: z.array(z.string()),
  nice: z.array(z.string()),
  later: z.array(z.string()),
  methods: z.array(z.object({ name: z.string(), apply: z.string(), source: z.string() })),
  facts: z.array(z.object({ fact: z.string(), sources: z.array(z.string()) })),
  corrections: z.array(z.object({ claim: z.string(), correct: z.string(), source: z.string() })),
  doubtful: z.array(z.string()),
  sources: z.array(z.object({ title: z.string(), url: z.string() })),
});
export type ResearchBrief = z.infer<typeof researchBriefSchema>;

/** A brief as stored on the work: plus who made it, whether the web was really searched, the cost. */
export interface StoredResearch extends ResearchBrief {
  model: string;
  web: boolean;
  costUsd: number;
  at: string;
}

export const REVIEW_SEVERITIES = ["critical", "major", "minor"] as const;
export const qualityReviewSchema = z.object({
  verdict: z.enum(["pass", "fix"]),
  scores: z.object({ request: z.number(), rules: z.number(), facts: z.number(), craft: z.number() }),
  issues: z.array(z.object({
    where: z.string(),
    severity: z.enum(REVIEW_SEVERITIES),
    rule: z.string(),
    problem: z.string(),
    fix: z.string(),
    source: z.string(),
  })),
  report: z.string(),
});
export type QualityReview = z.infer<typeof qualityReviewSchema>;
export const QUALITY_SCORE_LABELS: Record<keyof QualityReview["scores"], string> = {
  request: "Запит виконано", rules: "Правила Алекса", facts: "Факти", craft: "Якість роботи",
};

/** A critical or major issue, a score of 3 or less, or a "fix" verdict sends the work back to its author. */
export function needsFix(review: QualityReview) {
  return review.verdict === "fix"
    || review.issues.some(i => i.severity !== "minor")
    || Object.values(review.scores).some(score => score <= 3);
}

/** After the last allowed round the work goes on (set-and-forget), but Alex sees what is left. */
export function leftForAlex(review: QualityReview) {
  return review.issues.filter(i => i.severity === "critical" || (i.severity === "major" && review.scores.facts <= 2));
}

/** At most this many review → fix rounds per piece of work: the budget, not a person, ends the loop. */
export const MAX_FIX_ROUNDS = 2;

/** D-175: what the family switched on; until Alex answers, the defaults below apply. */
export interface QualitySettings {
  /** Online research and request analysis before the work. */
  research: boolean;
  /** A second review round after the fixes. */
  recheck: boolean;
  /** Alex's own extra rules for every agent (free text, kept short). */
  rules: string;
}
// Off until Alex says yes on the cost card (2026-12-08); his saved choice in Settings always wins.
export const DEFAULT_QUALITY_SETTINGS: QualitySettings = { research: false, recheck: false, rules: "" };
export const OWNER_RULES_MAX = 6000;

/** Keeps only the sources the web search really returned (a model can invent a plausible URL). */
export function keepFoundSources(brief: ResearchBrief, found: { url: string; title: string }[] | undefined): ResearchBrief & { web: boolean } {
  if (!found?.length) return { ...brief, web: false };
  const norm = (url: string) => url.trim().replace(/[?&]utm_source=openai$/, "").replace(/\/$/, "").toLowerCase();
  const known = new Map(found.map(f => [norm(f.url), f]));
  const ok = (url: string) => known.has(norm(url));
  const facts = brief.facts.map(f => ({ ...f, sources: f.sources.filter(ok) }));
  const sources = new Map<string, { title: string; url: string }>();
  for (const s of brief.sources) if (ok(s.url)) sources.set(norm(s.url), { title: s.title || known.get(norm(s.url))!.title, url: known.get(norm(s.url))!.url });
  for (const f of facts) for (const url of f.sources) if (!sources.has(norm(url))) sources.set(norm(url), { title: known.get(norm(url))!.title, url: known.get(norm(url))!.url });
  return {
    ...brief,
    facts: facts.filter(f => f.sources.length),
    // A "fact" without a real source is not a verified fact: it becomes a doubt the author must not state as certain.
    doubtful: [...brief.doubtful, ...facts.filter(f => !f.sources.length).map(f => f.fact)],
    methods: brief.methods.map(m => ({ ...m, source: ok(m.source) ? known.get(norm(m.source))!.url : "" })),
    corrections: brief.corrections.map(c => ({ ...c, source: ok(c.source) ? known.get(norm(c.source))!.url : "" })),
    sources: [...sources.values()].slice(0, 30),
    web: true,
  };
}

/** The compact part of a brief that an author (teacher, writer) needs while writing. */
export function briefForAuthor(brief: StoredResearch | ResearchBrief | undefined | null) {
  if (!brief) return null;
  return {
    summary: brief.summary, audience: brief.audience, format: brief.format,
    must: brief.must, nice: brief.nice, later: brief.later,
    methods: brief.methods.map(m => `${m.name}: ${m.apply}`),
    verifiedFacts: brief.facts.map(f => f.fact),
    corrections: brief.corrections.map(c => `${c.claim} → ${c.correct}`),
    doNotStateAsCertain: brief.doubtful,
  };
}
