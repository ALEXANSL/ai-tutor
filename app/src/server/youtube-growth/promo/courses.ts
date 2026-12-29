import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { COURSE_LESSON_ESTIMATE_USD } from "@/lib/course-studio";
import { needsFix } from "@/lib/quality";
import { COURSE_IDEAS_MAX, COURSE_MODULES, PROMO_STOP_USD, courseIdeaSchema, courseRunSchema, type CourseChoice, type CourseChoices, type CoursePrice, type CourseRun } from "@/lib/youtube-growth/contracts";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { publicTextProblem } from "@/lib/youtube-public-text";
import { forFamily } from "@/server/db/family-scope";
import { studioDeckId } from "@/server/decks/lesson-deck";
import { registerJobHandler } from "@/server/jobs/runner";
import { promptSection } from "@/server/prompt-sections";
import { researchBrief } from "@/server/quality/research";
import { reviewOutput, reviewRoute } from "@/server/quality/review";
import { listStudioCourses } from "@/server/studio/courses";
import { listStudioFormDrafts } from "@/server/studio/drafts";
import type { Actor } from "../auth/flow";
import { GrowthAuthError } from "../auth/google";
import { cut, same } from "./plan";
import { FILE, RECHECK_BELOW_USD, REVIEW_SEARCHES, askRole, failed, material, mover, newRun, quality, remarksOf, stepHandler, toCommon, type StepState } from "./steps";

/**
 * D-263: the same team compares subjects for the next adult course (docs/marketing/staff.md). It sees our courses
 * and the parent's wishes. The price comes from our own journal, never from a model, and nothing here starts a course.
 */
export const COURSE_CHOICE = "youtube.promo.course";

/** Only required fields and plain strings: both providers accept that. */
export const choiceDraftSchema = z.object({
  summary: z.string(),
  courses: z.array(z.object({ title: z.string(), skill: z.string(), audience: z.string(), outcome: z.string(), example: z.string(), tool: z.string(), modules: z.array(z.string()), gap: z.string(), why: z.string(), order: z.string(), risk: z.string(), source: z.string() })),
});
export type ChoiceDraft = z.infer<typeof choiceDraftSchema>;
interface State extends StepState { draft: ChoiceDraft | null; plan: CourseChoice | null; price: CoursePrice | null }
interface Row { id: string; status: string; created_at: string; payload: State }

/** The first letters of the words that carry the meaning, so that endings do not hide a repeat. */
const EMPTY = new Set(["курс", "курси", "для", "свій", "свого", "своєї", "власний", "with", "your", "from", "course"]);
/** Who it is for and which AI it uses: courses may share these and still teach different skills. */
const SETTING = /^(chatgpt|claude|gemini|copilot|бізнес|мал(ий|ого|ому)$|підприєм|новачк|початків)/u;
const stems = (title: string) => {
  const words = (title.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).filter(w => w.length > 2 && !EMPTY.has(w)), of = (list: string[]) => new Set(list.map(w => w.slice(0, 4)));
  return { all: of(words), skill: of(words.filter(w => !SETTING.test(w))) };
};
/** A repeat adds no new word about the skill. A repeat in other words is the reviewer's job. */
export function sameCourse(a: string, b: string): boolean {
  const x = stems(a), y = stems(b), named = x.skill.size > 0 && y.skill.size > 0, [s, t] = named ? [x.skill, y.skill] : [x.all, y.all];
  const both = [...s].filter(w => t.has(w)).length;
  return both > 0 && both === Math.min(s.size, t.size) && both / Math.max(s.size, t.size) >= (named ? 0.5 : 1);
}

/** The last word belongs to code: no repeat of our own course, 4–5 modules, only pages the search returned, no unsafe text. */
export function cleanChoice(draft: ChoiceDraft, known: { titles: string[]; sources: { url: string }[] }): { plan: CourseChoice; dropped: string[] } {
  const dropped: string[] = [], plan: CourseChoice = { summary: cut(draft.summary, 1000), ideas: [] };
  const drop = (what: string, why: string) => { dropped.push(`${cut(what, 80) || "без назви"}: ${why}`); };
  for (const c of draft.courses) {
    const modules = c.modules.map(m => cut(m, 300)).filter(Boolean), ours = known.titles.find(t => sameCourse(t, c.title));
    const problem = publicTextProblem(c.title.trim(), "title", [], true) ?? publicTextProblem([c.skill, c.outcome, ...modules].join("\n"), "description", [], true);
    if (problem) { drop(c.title, problem); continue; }
    if (ours) { drop(c.title, `повторює наш курс «${cut(ours, 80)}»`); continue; }
    if (plan.ideas.some(i => sameCourse(i.title, c.title))) { drop(c.title, "повтор у цьому ж списку"); continue; }
    if (modules.length < COURSE_MODULES.min || modules.length > COURSE_MODULES.max) { drop(c.title, `модулів ${modules.length}, а потрібно ${COURSE_MODULES.min}–${COURSE_MODULES.max}`); continue; }
    const source = known.sources.find(s => same(s.url) === same(c.source))?.url ?? null;
    const idea = courseIdeaSchema.safeParse({
      title: c.title, skill: cut(c.skill, 300), audience: cut(c.audience, 300), outcome: cut(c.outcome, 300), example: cut(c.example, 300), tool: cut(c.tool, 200), modules,
      gap: cut(c.gap, 500), why: cut(c.why, 700), order: cut(c.order, 500), risk: cut(c.risk, 500), source: source && /^https?:\/\//.test(source) ? source : null,
    });
    if (!idea.success) drop(c.title, "опис неповний"); else if (plan.ideas.length < COURSE_IDEAS_MAX) plan.ideas.push(idea.data);
  }
  return { plan, dropped };
}

const PAGE = 1000;
/** What one finished module of our Ukrainian adult courses really cost, with its share of the course plan and the voice. */
async function modulePrice(familyId: string, courses: { id: string; modules: number; ready: number }[]): Promise<CoursePrice> {
  const finished = courses.filter(c => c.modules > 0 && c.ready === c.modules).map(c => ({ ...c, usd: 0, known: true }));
  const owner = new Map(finished.flatMap(c => [c.id, ...Array.from({ length: c.modules }, (_, i) => studioDeckId(familyId, c.id, i))].map(work => [work, c] as const))), works = [...owner.keys()];
  for (let after = ""; works.length;) {
    let query = forFamily(familyId).select("ai_calls", "id,ref_id,status,cost_usd").eq("ref_table", "jobs").in("ref_id", works);
    if (after) query = query.gt("id", after);
    const { data, error } = await query.order("id", { ascending: true }).limit(PAGE).returns<{ id: string; ref_id: string; status: string; cost_usd: number | string | null }[]>();
    failed(error);
    for (const r of data ?? []) {
      const course = owner.get(r.ref_id)!, usd = Number(r.cost_usd ?? 0);
      course.usd += usd;
      // The router writes 0 when a model has no price: a successful call for 0 is unknown, not free (as in reports/costs.ts).
      if (r.status === "ok" && !(usd > 0)) course.known = false;
    }
    if ((data?.length ?? 0) < PAGE) break;
    after = data!.at(-1)!.id;
  }
  const measured = finished.filter(c => c.known), count = measured.reduce((n, c) => n + c.modules, 0), total = measured.reduce((n, c) => n + c.usd, 0);
  return total > 0 ? { moduleUsd: Math.round(total / count * 100) / 100 || 0.01, modules: count } : { moduleUsd: COURSE_LESSON_ESTIMATE_USD, modules: 0 };
}

async function knownOf(familyId: string) {
  const [all, forms] = await Promise.all([listStudioCourses(familyId), listStudioFormDrafts(familyId)]);
  const ours = all.filter(c => c.audience === "adult" && !c.archived), drafts = forms.filter(d => d.values.audience === "adult" && !d.projectId && !d.archived && d.values.title.trim()).map(d => d.values.title.trim());
  return { titles: [...ours.map(c => c.title), ...drafts], ours, input: { ourCourses: ours.map(c => ({ title: c.title, language: c.language, modules: c.lessons })), drafts } };
}
const priceOf = (familyId: string, ours: Awaited<ReturnType<typeof knownOf>>["ours"]) => modulePrice(familyId, ours.filter(c => c.language === "uk" && c.modules).map(c => ({ id: c.id, modules: c.lessons.length, ready: c.moduleCounts?.ready ?? 0 })));

function toRun(row: Row): CourseRun | null {
  const common = toCommon(row.payload, row.status), ready = common.state === "ready";
  return courseRunSchema.safeParse({ id: row.id, at: new Date(row.created_at).toISOString(), plan: ready ? row.payload.plan : null, price: ready ? row.payload.price : null, ...common }).data ?? null;
}
export async function readCourseRuns(familyId: string): Promise<CourseRun[]> {
  if (!GROWTH_FLAGS.team) throw new GrowthAuthError("feature_off");
  const { data, error } = await forFamily(familyId).select("jobs", "id,status,created_at,payload").eq("type", COURSE_CHOICE).order("created_at", { ascending: false }).limit(10).returns<Row[]>();
  failed(error);
  return (data ?? []).flatMap(r => toRun(r) ?? []);
}
export async function readCourses(familyId: string): Promise<CourseChoices> {
  const [latest = null, ...older] = await readCourseRuns(familyId);
  return { skill: promptSection(FILE, "version"), latest, previous: latest && latest.state !== "ready" ? older.find(r => r.state === "ready") ?? null : null };
}
export async function startCourses(actor: Actor, wishes: string): Promise<CourseChoices> {
  if (!GROWTH_FLAGS.team) throw new GrowthAuthError("feature_off");
  const payload: State = { ...newRun(actor.userId, wishes), draft: null, plan: null, price: null };
  // One comparison at a time: the key is unique while the job is waiting or running.
  const { error } = await forFamily(actor.familyId).insert("jobs", { id: randomUUID(), type: COURSE_CHOICE, status: "queued", payload, dedupe_key: "promo:course", max_attempts: 2 });
  if (error?.code === "23505") throw new GrowthAuthError("already_running");
  failed(error);
  return readCourses(actor.familyId);
}

async function advance(familyId: string, id: string, s: State): Promise<{ next: State; done: boolean }> {
  const { at, over } = mover(s), kind = "adult" as const, ref = { table: "jobs", id };
  const notes = [promptSection(FILE, "course_research_task"), promptSection(FILE, kind), s.wishes && `Побажання власника: ${s.wishes}`].filter(Boolean).join("\n\n");
  switch (s.step) {
    case "research": {
      const { input } = await knownOf(familyId), brief = await researchBrief(familyId, { kind: quality(kind), title: "Наступний практичний курс про ШІ для дорослих: одна навичка, 4–5 модулів по 20–28 хвилин", notes, material: input, ref });
      return at({ brief }, "strategy", brief);
    }
    case "strategy": case "fix": {
      const again = s.step === "fix", { titles, ours, input } = await knownOf(familyId), price = await priceOf(familyId, ours);
      let w: Awaited<ReturnType<typeof askRole<ChoiceDraft>>>;
      try { w = await askRole(familyId, kind, id, "product", "youtube.promo.product", choiceDraftSchema, { wishes: s.wishes, research: material(s.brief), ...input, previous: again ? s.draft : null, remarks: again ? remarksOf(s) : [] }); }
      // The comparison is already paid for. A failed correction must not throw it away.
      catch (e) { if (!again) throw e; console.error("growth course fix", (e as Error).name); return over(at({}, s.step), { check: s.review ? "open" : "none" }); }
      const { plan, dropped } = cleanChoice(w.draft, { titles, sources: s.brief?.sources ?? [] }), empty = !plan.ideas.length;
      const r = at({ draft: w.draft, author: w.author, plan, dropped, price }, again ? "recheck" : empty ? "fix" : "review", w);
      return r.next.spentUsd >= (again ? RECHECK_BELOW_USD : PROMO_STOP_USD) || (again && empty) ? over(r, { check: again && s.review ? "fixed" : "none" }) : r;
    }
    case "review": case "recheck": {
      const again = s.step === "recheck";
      try {
        const { input } = await knownOf(familyId), route = await reviewRoute(familyId, s.author);
        const checked = await reviewOutput(familyId, { kind: quality(kind), title: "Порівняння наступних курсів", notes: `${promptSection(FILE, "course_review_task")}\n\n${notes}`, brief: s.brief, author: s.author, ref, output: { courses: s.plan, ...input } }, { ...route, params: { ...route.params, web_search: { max_calls: REVIEW_SEARCHES } } });
        const r = at({ review: checked.review }, "fix", checked);
        if (!needsFix(checked.review)) return over(r, { check: "passed" });
        return again || r.next.spentUsd >= PROMO_STOP_USD ? over(r, { check: "open" }) : r;
      } catch (e) {
        console.error("growth course review", (e as Error).name);
        return over(at({}, s.step), { check: again && s.review ? "fixed" : "none" });
      }
    }
    default: throw new Error(`no such step: ${s.step}`);
  }
}
const handler = stepHandler<State>({
  advance: (job, s) => advance(job.family_id, job.id, s),
  close: async (job, s) => {
    if (!s.draft) return null;
    const { titles, ours } = await knownOf(job.family_id);
    return { ...s, ...cleanChoice(s.draft, { titles, sources: s.brief?.sources ?? [] }), price: s.price ?? await priceOf(job.family_id, ours) };
  },
});
export const runCourses = handler.run;
export const registerCourseChoiceJob = () => registerJobHandler(COURSE_CHOICE, handler);
