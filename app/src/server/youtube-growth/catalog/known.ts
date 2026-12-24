import "server-only";
import type { Kind } from "@/lib/youtube-growth/contracts";
import type { NarratedDeck } from "@/lib/narrated-deck";
import type { ScenarioSeries } from "@/lib/scenario-studio";
import { youtubeId } from "@/lib/youtube-series";
import { forFamily, type FamilyScope } from "@/server/db/family-scope";
import type { NewsIssue } from "@/server/news/store";
import { GrowthStoreError } from "../store/batches";

export type ItemType = "lesson" | "course_module" | "news" | "short" | "other";
/** A video this app put on YouTube, and what it was made from. */
export interface KnownVideo { videoId: string; kind: Kind; type: ItemType; jobId: string; title: string; language: "uk" | "en"; videoAt: string | null; parentVideoId: string | null }

type Course = NonNullable<NonNullable<NarratedDeck["generated"]>["course"]>;
interface DeckRow { id: string; title: string | null; digest: string | null; youtube: { videoId?: string | null; videoAt?: string | null } | null; short: { videoId?: string; at?: string } | null; course: Partial<Course> | null }
interface SeriesRow { id: string; request: ScenarioSeries["request"] | null; episodes: ScenarioSeries["episodes"] | null }
interface NewsRow { id: string; title: string | null; videoId: string | null; reels: NewsIssue["reels"] | null }

/** Read from the rows that publishing keeps. A failed part is an error: a gap here could let one channel's files into the other. */
export async function knownVideos(familyId: string, scope: FamilyScope = forFamily(familyId)): Promise<Map<string, KnownVideo>> {
  const [decks, series, news] = await Promise.all([
    scope.select("jobs", "id,title:deck_card->>title,digest:deck_card->>digest,youtube:deck_card->youtube,short:payload->short->youtube,course:payload->generated->course").eq("type", "presentation.deck").returns<DeckRow[]>(),
    scope.select("jobs", "id,request:payload->request,episodes:payload->episodes").eq("type", "scenario.series").returns<SeriesRow[]>(),
    scope.select("jobs", "id,title:payload->>title,videoId:payload->>videoId,reels:payload->reels").eq("type", "news.issue").returns<NewsRow[]>(),
  ]);
  if (decks.error || series.error || news.error) throw new GrowthStoreError("storage_unavailable");
  const all = new Map<string, KnownVideo>();
  const add = (v: Omit<KnownVideo, "videoId"> & { videoId: string | null | undefined }) => { if (v.videoId && !all.has(v.videoId)) all.set(v.videoId, { ...v, videoId: v.videoId }); };
  for (const d of decks.data ?? []) {
    const adult = d.course?.audience === "adult" || !!d.course?.news, title = d.title?.trim() ?? "";
    const shared = { kind: adult ? "adult" : "kids", jobId: d.id, title, language: d.course?.language === "en" ? "en" : "uk" } as const;
    const lesson = d.youtube?.videoId ?? null;
    add({ ...shared, videoId: lesson, videoAt: d.youtube?.videoAt ?? null, parentVideoId: null, type: d.course?.news ? "news" : d.course ? "course_module" : d.digest === "true" ? "other" : "lesson" });
    add({ ...shared, videoId: d.short?.videoId, videoAt: d.short?.at ?? null, parentVideoId: lesson, type: "short" });
  }
  for (const s of series.data ?? []) (s.episodes ?? []).forEach((e, i) => add({
    // The kids' channel is the only one series are uploaded to.
    kind: "kids", videoId: e.youtube?.videoId ?? youtubeId(e.videoUrl), type: "other", jobId: s.id, title: `${s.request?.title ?? ""}: ${i + 1}`, language: "uk", videoAt: e.youtube?.at ?? null, parentVideoId: null,
  }));
  for (const n of news.data ?? []) {
    add({ kind: "adult", videoId: n.videoId, type: "news", jobId: n.id, title: n.title ?? "", language: "uk", videoAt: null, parentVideoId: null });
    for (const [language, reel] of Object.entries(n.reels ?? {})) add({ kind: "adult", videoId: reel?.videoId, type: "news", jobId: n.id, title: n.title ?? "", language: language === "en" ? "en" : "uk", videoAt: null, parentVideoId: null });
  }
  return all;
}
