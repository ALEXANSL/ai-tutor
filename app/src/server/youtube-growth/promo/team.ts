import "server-only";
import { randomUUID } from "node:crypto";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { PROMO_STOP_USD, promoRunSchema, type Kind, type Promo, type PromoPlan, type PromoRun } from "@/lib/youtube-growth/contracts";
import { needsFix, type StoredResearch } from "@/lib/quality";
import { documentId } from "@/server/audiobooks/store";
import { forFamily } from "@/server/db/family-scope";
import { registerJobHandler, type JobRow } from "@/server/jobs/runner";
import { promptSection } from "@/server/prompt-sections";
import { researchBrief } from "@/server/quality/research";
import { reviewOutput, reviewRoute } from "@/server/quality/review";
import type { Actor } from "../auth/flow";
import { GrowthAuthError } from "../auth/google";
import { recentCatalog } from "../catalog/known";
import { addVariant, channelOf, createAction, listActions } from "../editorial/actions";
import { changeTopic, createTopic, listTopics } from "../research/topics";
import { cleanPlan, draftSchema, isEmpty, type Draft, type Known } from "./plan";
import { FILE, RECHECK_BELOW_USD, REVIEW_SEARCHES, askRole, failed, markTaken, material, mover, newRun, quality, remarksOf, stepHandler, toCommon, type StepState } from "./steps";

/**
 * D-262: the marketing team (docs/marketing/team.md). One `jobs` row is one run: every step is saved
 * before the next one starts, so a restart never pays twice for finished work. It starts only from
 * the parent's button and never writes to YouTube. The models get our own titles and the parent's
 * wishes, and none of Google's numbers (docs/adr/youtube-growth.md, section 7).
 */
const rowType = (kind: Kind) => `youtube.promo.${kind}`, TITLES = 150;

interface State extends StepState { draft: Draft | null; plan: PromoPlan | null }
interface Row { id: string; status: string; created_at: string; payload: State }

function toRun(row: Row, kind: Kind): PromoRun | null {
  const common = toCommon(row.payload, row.status);
  return promoRunSchema.safeParse({ id: row.id, kind, at: new Date(row.created_at).toISOString(), plan: common.state === "ready" ? row.payload.plan : null, ...common }).data ?? null;
}
async function rows(familyId: string, kind: Kind): Promise<PromoRun[]> {
  const { data, error } = await forFamily(familyId).select("jobs", "id,status,created_at,payload").eq("type", rowType(kind)).order("created_at", { ascending: false }).limit(10).returns<Row[]>();
  failed(error);
  return (data ?? []).flatMap(r => toRun(r, kind) ?? []);
}
export async function readPromo(familyId: string, kind: Kind): Promise<Promo> {
  if (!GROWTH_FLAGS.team) throw new GrowthAuthError("feature_off");
  const [latest = null, ...older] = await rows(familyId, kind);
  return { skill: promptSection(FILE, "version"), latest, previous: latest && latest.state !== "ready" ? older.find(r => r.state === "ready") ?? null : null };
}

export async function startPromo(actor: Actor, kind: Kind, wishes: string): Promise<Promo> {
  if (!GROWTH_FLAGS.team) throw new GrowthAuthError("feature_off");
  await channelOf(actor.familyId, kind);
  const payload: State = { ...newRun(actor.userId, wishes), draft: null, plan: null };
  // One running team per channel: the key is unique while the job is waiting or running.
  const { error } = await forFamily(actor.familyId).insert("jobs", { id: randomUUID(), type: rowType(kind), status: "queued", payload, dedupe_key: `promo:${kind}`, max_attempts: 2 });
  if (error?.code === "23505") throw new GrowthAuthError("already_running");
  failed(error);
  return readPromo(actor.familyId, kind);
}

/** What the team may see: our titles, open topics and the videos no decision is open for. */
async function knownOf(familyId: string, kind: Kind, brief: StoredResearch | null) {
  const [catalog, actions, topics] = await Promise.all([recentCatalog(familyId), listActions(familyId, kind), listTopics(familyId, kind)]);
  const ours = [...catalog.videos.values()].filter(v => v.kind === kind && v.title), busy = new Set(actions.filter(a => a.status !== "closed" && a.status !== "rejected").map(a => a.videoId));
  const free = ours.filter(v => v.type !== "short" && v.type !== "news" && !busy.has(v.videoId)).slice(-TITLES);
  const known: Known = { kind, candidates: new Map(free.map(v => [v.videoId, v.title])), videos: new Map(ours.map(v => [v.videoId, v.title])), sources: brief?.sources ?? [] };
  return { known, input: {
    candidates: free.map(v => ({ videoId: v.videoId, title: v.title, group: v.group ?? "", language: v.language })),
    otherVideos: ours.filter(v => !free.includes(v) && v.type !== "short").map(v => v.title).slice(-TITLES),
    openTopics: topics.filter(t => t.status !== "rejected").map(t => t.topic?.title ?? t.research.query).slice(0, 50),
  } };
}

const write = (role: "strategist" | "editor", familyId: string, kind: Kind, id: string, input: unknown) => askRole(familyId, kind, id, role, `youtube.promo.${role}`, draftSchema, input);

/** One step. The answer says what changed and whether the run is over. */
async function advance(familyId: string, kind: Kind, id: string, s: State): Promise<{ next: State; done: boolean }> {
  const { at, over } = mover(s);
  const notes = [promptSection(FILE, "research_task"), promptSection(FILE, kind), s.wishes && `Побажання власника: ${s.wishes}`].filter(Boolean).join("\n\n");
  switch (s.step) {
    case "research": {
      const brief = await researchBrief(familyId, { kind: quality(kind), title: kind === "kids" ? "Просування дитячого освітнього YouTube-каналу українською" : "Просування YouTube-каналу з курсами про ШІ для дорослих", notes, ref: { table: "jobs", id } });
      return at({ brief }, "strategy", brief);
    }
    case "strategy": {
      const { input } = await knownOf(familyId, kind, s.brief), w = await write("strategist", familyId, kind, id, { wishes: s.wishes, research: material(s.brief), ...input });
      return at({ draft: w.draft }, "editing", w);
    }
    case "editing": case "fix": {
      const { known, input } = await knownOf(familyId, kind, s.brief), again = s.step === "fix";
      const remarks = again ? remarksOf(s) : [];
      let w: Awaited<ReturnType<typeof write>>;
      try { w = await write("editor", familyId, kind, id, { wishes: s.wishes, research: material(s.brief), candidates: input.candidates, plan: s.draft, remarks }); }
      catch (e) { if (!again) throw e; console.error("growth promo fix", (e as Error).name); return over(at({}, s.step), { check: s.review ? "open" : "none" }); }
      const { plan, dropped } = cleanPlan(w.draft, known), r = at({ draft: w.draft, author: w.author, plan, dropped }, again ? "recheck" : isEmpty(plan) ? "fix" : "review", w);
      if (r.next.spentUsd >= (again ? RECHECK_BELOW_USD : PROMO_STOP_USD) || (again && isEmpty(plan))) return over(r, { check: again && s.review ? "fixed" : "none" });
      return r;
    }
    case "review": case "recheck": {
      const again = s.step === "recheck";
      try {
        const { known } = await knownOf(familyId, kind, s.brief), route = await reviewRoute(familyId, s.author);
        const checked = await reviewOutput(familyId, { kind: quality(kind), title: "План просування YouTube-каналу", notes: `${promptSection(FILE, "review_task")}\n\n${notes}`, brief: s.brief, author: s.author, ref: { table: "jobs", id },
          output: { plan: s.plan, ourVideos: [...known.videos.values()].slice(-TITLES) } }, { ...route, params: { ...route.params, web_search: { max_calls: REVIEW_SEARCHES } } });
        const r = at({ review: checked.review }, "fix", checked);
        if (!needsFix(checked.review)) return over(r, { check: "passed" });
        return again || r.next.spentUsd >= PROMO_STOP_USD ? over(r, { check: "open" }) : r;
      } catch (e) {
        // The plan is already paid for. It is shown with an honest mark that nobody checked it.
        console.error("growth promo review", (e as Error).name);
        return over(at({}, s.step), { check: again && s.review ? "fixed" : "none" });
      }
    }
  }
}

const kindOf = (job: JobRow): Kind => job.type === rowType("adult") ? "adult" : "kids";
const handler = stepHandler<State>({
  advance: (job, s) => advance(job.family_id, kindOf(job), job.id, s),
  close: async (job, s) => s.draft && { ...s, ...cleanPlan(s.draft, (await knownOf(job.family_id, kindOf(job), s.brief)).known) },
});
export const runPromo = handler.run;
export function registerPromoJobs(): void {
  for (const kind of ["kids", "adult"] as const) registerJobHandler(rowType(kind), handler);
}

/** Moves one proposal to «Теми» or «Рішення» as a draft. The keys come from the run, so pressing twice makes one. */
export async function takePromo(actor: Actor, kind: Kind, input: { run: string; item: "topic" | "video"; index: number }): Promise<Promo> {
  const { familyId } = actor, run = (await rows(familyId, kind)).find(r => r.id === input.run), mark = `${input.item}:${input.index}`, key = documentId(`${input.run}:${mark}`);
  if (!run?.plan) throw new GrowthAuthError("not_found");
  if (input.item === "topic") {
    const t = run.plan.topics[input.index];
    if (!t) throw new GrowthAuthError("not_found");
    const card = await createTopic(actor, kind, { key, research: { query: t.query, language: t.language, region: "Інтернет", day: run.at.slice(0, 10), source: "Команда просування (ШІ)", url: t.source, note: t.why, estimate: false } });
    if (card.status === "note" && !card.topic) await changeTopic(actor, kind, card.id, { version: card.version, to: "draft", topic: { title: t.title, audience: t.audience, difference: t.difference, goal: t.goal, check: t.check, owner: "Тато" } });
  } else {
    const v = run.plan.videos[input.index];
    if (!v) throw new GrowthAuthError("not_found");
    let action = await createAction(actor, kind, { key, videoId: v.videoId, plan: { field: v.field, check: v.check, goal: "impressionsCtr", guard: "averageViewDuration", days: 28, stop: "Повернути попередній вигляд, якщо відео почнуть закривати помітно раніше." } });
    const contents = v.field === "title" ? v.titles.map(text => ({ field: "title" as const, text, why: v.why }))
      : [{ field: "thumbnail" as const, brief: v.brief, alt: v.alt, source: "Нова картинка за цим описом, без чужих фото", why: v.why, rights: true as const }];
    for (const [i, content] of contents.entries()) if (action.status === "draft" && !action.variants.some(x => x.slot === i + 1)) action = await addVariant(actor, kind, action.id, { version: action.version, slot: i + 1, content });
  }
  await markTaken(familyId, rowType(kind), run.id, mark);
  return readPromo(familyId, kind);
}
