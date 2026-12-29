import "server-only";
import { z } from "zod";
import { promoPostSchema, promoTopicSchema, promoVideoSchema, type Kind, type PromoPlan } from "@/lib/youtube-growth/contracts";
import { publicTextProblem } from "@/lib/youtube-public-text";

/** What the strategist and the editor answer with. Only required fields and plain strings: both providers accept that. */
export const draftSchema = z.object({
  summary: z.string(),
  topics: z.array(z.object({ title: z.string(), query: z.string(), language: z.enum(["uk", "en"]), audience: z.string(), difference: z.string(), goal: z.string(), check: z.string(), why: z.string(), source: z.string() })),
  videos: z.array(z.object({ videoId: z.string(), field: z.enum(["title", "thumbnail"]), titles: z.array(z.string()), brief: z.string(), alt: z.string(), why: z.string(), check: z.string() })),
  posts: z.array(z.object({ place: z.string(), why: z.string(), text: z.string(), videoId: z.string() })),
});
export type Draft = z.infer<typeof draftSchema>;

export interface Known {
  kind: Kind;
  /** Videos the team may repackage, by id. */
  candidates: Map<string, string>;
  /** Every video of the channel, by id. */
  videos: Map<string, string>;
  sources: { url: string }[];
}
export const cut = (s: string, max: number) => { const t = s.trim(); return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`; };
export const same = (url: string) => url.trim().replace(/[?&]utm_source=openai$/, "").replace(/\/$/, "").toLowerCase();

/**
 * The last word belongs to code, not to a model: only our own videos, only pages the search returned,
 * and no public text that would be refused at publishing. What is dropped is said, never hidden.
 */
export function cleanPlan(draft: Draft, known: Known): { plan: PromoPlan; dropped: string[] } {
  const dropped: string[] = [], adult = known.kind === "adult", plan: PromoPlan = { summary: cut(draft.summary, 1000), topics: [], videos: [], posts: [] };
  const drop = (what: string, why: string) => { dropped.push(`${cut(what, 80) || "без назви"}: ${why}`); };
  for (const t of draft.topics) {
    const problem = publicTextProblem(t.title.trim(), "title", [], adult);
    if (problem) { drop(t.title, problem); continue; }
    const source = known.sources.find(s => same(s.url) === same(t.source))?.url ?? null;
    const topic = promoTopicSchema.safeParse({ title: t.title, query: cut(t.query, 200), language: t.language, audience: cut(t.audience, 200), difference: cut(t.difference, 500), goal: cut(t.goal, 500), check: cut(t.check, 500), why: cut(t.why, 1000), source: source && source.length <= 500 ? source : null });
    if (!topic.success) drop(t.title, "опис неповний"); else if (plan.topics.length < 3) plan.topics.push(topic.data);
  }
  for (const v of draft.videos) {
    const current = known.candidates.get(v.videoId);
    if (current === undefined) { drop(v.videoId, "цього відео немає серед доступних для зміни"); continue; }
    if (plan.videos.some(x => x.videoId === v.videoId)) { drop(current, "друга зміна того самого відео"); continue; }
    const titles: string[] = [];
    if (v.field === "title") for (const title of v.titles.map(x => x.trim())) {
      const problem = title === current ? "це нинішня назва" : publicTextProblem(title, "title", [], adult);
      if (problem) drop(title, problem); else if (titles.length < 2 && !titles.includes(title)) titles.push(title);
    }
    const brief = v.field === "thumbnail" ? cut(v.brief, 1000) : "", alt = v.field === "thumbnail" ? cut(v.alt, 300) : "";
    if (v.field === "title" ? !titles.length : !brief || !alt) { drop(current, "немає готового варіанта"); continue; }
    const video = promoVideoSchema.safeParse({ videoId: v.videoId, current, field: v.field, titles, brief, alt, why: cut(v.why, 500), check: cut(v.check, 1000) });
    if (!video.success) drop(current, "опис неповний"); else if (plan.videos.length < 3) plan.videos.push(video.data);
  }
  for (const p of draft.posts) {
    const problem = p.text.trim().length > 1200 ? "задовгий допис" : publicTextProblem(p.text, "description", [], adult);
    if (problem) { drop(p.place, problem); continue; }
    const post = promoPostSchema.safeParse({ place: cut(p.place, 200), why: cut(p.why, 500), text: p.text, videoId: known.videos.has(p.videoId) ? p.videoId : null });
    if (!post.success) drop(p.place, "опис неповний"); else if (plan.posts.length < 2) plan.posts.push(post.data);
  }
  return { plan, dropped };
}
export const isEmpty = (plan: PromoPlan) => !plan.topics.length && !plan.videos.length && !plan.posts.length;
