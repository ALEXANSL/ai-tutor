import "server-only";
import type { ItemType, Kind } from "@/lib/youtube-growth/contracts";
import type { NarratedDeck } from "@/lib/narrated-deck";
import type { ScenarioSeries } from "@/lib/scenario-studio";
import { youtubeId } from "@/lib/youtube-series";
import { ttlCache } from "@/server/cache/ttl";
import { forFamily, type FamilyScope } from "@/server/db/family-scope";
import { studioDeckId } from "@/server/decks/lesson-deck";
import type { NewsIssue } from "@/server/news/store";
import { GrowthStoreError } from "../store/batches";

interface Source { kind: Kind; type: Exclude<ItemType, "short">; jobId: string; title: string; group: string | null; language: "uk" | "en" }
/** A presentation a video can be made from. */
export type KnownLesson = Source;
/** A video this app put on YouTube, and what it was made from. */
export interface KnownVideo extends Omit<Source, "type"> { videoId: string; type: ItemType; format: "long" | "short" | null }
/** Anything money was spent on. `lessons` are the presentations of a Studio project, made or not. */
export interface Work { kind: Kind; title: string; lessons?: string[] }
export interface Catalog { videos: Map<string, KnownVideo>; lessons: Map<string, KnownLesson>; works: Map<string, Work> }

type Course = NonNullable<NonNullable<NarratedDeck["generated"]>["course"]>;
interface DeckRow { id: string; title: string | null; digest: string | null; subjectId: string | null; youtube: { videoId?: string | null } | null; short: { videoId?: string } | null; course: Partial<Course> | null }
interface SeriesRow { id: string; request: ScenarioSeries["request"] | null; episodes: ScenarioSeries["episodes"] | null }
interface NewsRow { id: string; title: string | null; videoId: string | null; reels: NewsIssue["reels"] | null }
interface ProjectRow { id: string; title: string | null; requestTitle: string | null; lessonCount: string | null; output: string | null; audience: string | null }
const NEWS = "Новини ШІ";

/** Read from the rows that publishing keeps. A failed part is an error: a gap here could let one channel's files into the other. */
export async function readCatalog(familyId: string, scope: FamilyScope = forFamily(familyId)): Promise<Catalog> {
  const [decks, series, news, projects, subjects] = await Promise.all([
    scope.select("jobs", "id,title:deck_card->>title,digest:deck_card->>digest,subjectId:deck_card->>subjectId,youtube:deck_card->youtube,short:payload->short->youtube,course:payload->generated->course").eq("type", "presentation.deck").returns<DeckRow[]>(),
    scope.select("jobs", "id,request:payload->request,episodes:payload->episodes").eq("type", "scenario.series").returns<SeriesRow[]>(),
    scope.select("jobs", "id,title:payload->>title,videoId:payload->>videoId,reels:payload->reels").eq("type", "news.issue").returns<NewsRow[]>(),
    scope.select("jobs", "id,title:payload->plan->>title,requestTitle:payload->request->>title,lessonCount:payload->request->>lessonCount,output:payload->request->>output,audience:payload->request->>audience").eq("type", "studio.project").returns<ProjectRow[]>(),
    scope.select("subjects", "id,name:name_uk").returns<{ id: string; name: string }[]>(),
  ]);
  if (decks.error || series.error || news.error || projects.error || subjects.error) throw new GrowthStoreError("storage_unavailable");
  const subjectName = new Map((subjects.data ?? []).map(s => [s.id, s.name.trim()])), courseName = new Map<string, string>(), works = new Map<string, Work>();
  // D-225: a module carries no link to its course; its id is made from the course's.
  for (const p of projects.data ?? []) {
    const modules = Number(p.lessonCount) || 0;
    works.set(p.id, { kind: p.audience === "adult" ? "adult" : "kids", title: (p.title || p.requestTitle || "").trim(), lessons: p.output === "presentation" ? Array.from({ length: Math.max(1, modules) }, (_, i) => studioDeckId(familyId, p.id, i)) : [] });
    if (p.output !== "presentation" || (modules < 2 && p.audience !== "adult")) continue;
    for (let i = 0; i < Math.max(1, modules); i++) courseName.set(studioDeckId(familyId, p.id, i), (p.title || p.requestTitle || "").trim());
  }
  const videos = new Map<string, KnownVideo>(), lessons = new Map<string, KnownLesson>();
  const add = (videoId: string | null | undefined, v: Omit<KnownVideo, "videoId">) => { if (videoId && !videos.has(videoId)) videos.set(videoId, { ...v, videoId }); };
  for (const d of decks.data ?? []) {
    const adult = d.course?.audience === "adult" || !!d.course?.news, subject = subjectName.get(d.subjectId ?? "");
    const source: KnownLesson = {
      kind: adult ? "adult" : "kids", jobId: d.id, title: d.title?.trim() ?? "", language: d.course?.language === "en" ? "en" : "uk",
      type: d.course?.news ? "news" : d.course ? "course_module" : d.digest === "true" ? "other" : "lesson",
      group: (d.course?.news ? NEWS : adult ? courseName.get(d.id) : subject ?? courseName.get(d.id)) || null,
    };
    lessons.set(d.id, source); works.set(d.id, { kind: source.kind, title: source.title });
    add(d.youtube?.videoId, { ...source, format: "long" });
    add(d.short?.videoId, { ...source, type: "short", format: "short" });
  }
  for (const s of series.data ?? []) works.set(s.id, { kind: "kids", title: s.request?.title ?? "" });
  for (const s of series.data ?? []) (s.episodes ?? []).forEach((e, i) => add(e.youtube?.videoId ?? youtubeId(e.videoUrl), {
    // The kids' channel is the only one series are uploaded to.
    kind: "kids", type: "other", jobId: s.id, title: `${s.request?.title ?? ""}: ${i + 1}`, group: null, language: "uk", format: null,
  }));
  for (const n of news.data ?? []) {
    const issue = { kind: "adult", type: "news", jobId: n.id, title: n.title ?? "", group: NEWS, format: null } as const;
    works.set(n.id, { kind: "adult", title: issue.title });
    add(n.videoId, { ...issue, language: "uk" });
    for (const [language, reel] of Object.entries(n.reels ?? {})) add(reel?.videoId, { ...issue, language: language === "en" ? "en" : "uk" });
  }
  return { videos, lessons, works };
}
export const knownVideos = async (familyId: string): Promise<Map<string, KnownVideo>> => (await readCatalog(familyId)).videos;

/** Our own titles, no Google numbers. Reading them opens every presentation, about two seconds, so a page uses one reading for a while. */
const recent = ttlCache<Catalog>(5 * 60_000);
export const recentCatalog = (familyId: string): Promise<Catalog> => recent.get(familyId, () => readCatalog(familyId));
