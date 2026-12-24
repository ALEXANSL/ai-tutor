import "server-only";
import { randomUUID } from "node:crypto";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { linkStateSchema, videoLinkSchema, type Channel, type Kind, type LinkInput, type LinkState, type VideoLink } from "@/lib/youtube-growth/contracts";
import { forFamily } from "@/server/db/family-scope";
import { openConnection } from "../auth/connection";
import type { Actor } from "../auth/flow";
import { GrowthAuthError } from "../auth/google";
import { readCatalog, recentCatalog, type Catalog, type KnownLesson } from "./known";

interface Row { video_id: string; item_type: string | null; job_id: string | null; link_method: "none" | "auto" | "parent"; version: number }
const COLUMNS = "video_id,item_type,job_id,link_method,version";

const linkOf = (videoId: string, source: Omit<KnownLesson, "type"> & { type: VideoLink["type"] }, by: VideoLink["by"], lessonId: string | null): VideoLink | null => {
  const link = videoLinkSchema.safeParse({ videoId, type: source.type, lessonId, lessonTitle: source.title.slice(0, 500), group: source.group?.slice(0, 200) ?? null, language: source.language, by });
  return link.success ? link.data : null;
};
/** What the upload itself recorded always wins: a link by hand is only for the videos it says nothing about. */
function resolve(catalog: Catalog, kind: Kind, videoId: string, row: Row | undefined): VideoLink | null {
  const own = catalog.videos.get(videoId);
  // A video of the other role is not explained by this one (Q14).
  if (own) return own.kind === kind ? linkOf(videoId, own, "app", catalog.lessons.has(own.jobId) ? own.jobId : null) : null;
  const lesson = row?.link_method === "parent" && row.job_id ? catalog.lessons.get(row.job_id) : undefined;
  return lesson?.kind === kind ? linkOf(videoId, { ...lesson, type: row!.item_type === "short" ? "short" : lesson.type }, "parent", lesson.jobId) : null;
}
async function storedRows(familyId: string, { kind, channelId }: Channel, videoId?: string): Promise<Map<string, Row>> {
  if (!GROWTH_FLAGS.links) return new Map();
  const query = forFamily(familyId).select("growth_videos", COLUMNS).eq("kind", kind).eq("channel_id", channelId);
  const { data, error } = await (videoId ? query.eq("video_id", videoId) : query.eq("link_method", "parent")).returns<Row[]>();
  if (error) throw new GrowthAuthError("storage_unavailable");
  return new Map((data ?? []).map(r => [r.video_id, r]));
}

/** For the list. Null when the catalogue could not be read: the numbers are shown without it. */
export async function linksFor(familyId: string, channel: Channel): Promise<{ of: (videoIds: string[]) => VideoLink[]; formats: Pick<Map<string, "long" | "short">, "get"> } | null> {
  try {
    const [catalog, rows] = await Promise.all([recentCatalog(familyId), storedRows(familyId, channel)]);
    const of = (ids: string[]) => ids.flatMap(id => resolve(catalog, channel.kind, id, rows.get(id)) ?? []);
    return { of, formats: { get: id => catalog.videos.get(id)?.format ?? (rows.get(id)?.item_type === "short" ? "short" : undefined) } };
  } catch (e) { console.error("youtube growth: catalogue", { errorType: e instanceof Error ? e.name : "unknown" }); return null; }
}

/** Google has to say that the video is on this very channel. */
export async function assertOnChannel(familyId: string, kind: Kind, videoId: string, fetchImpl: typeof fetch): Promise<Channel> {
  const access = await openConnection(familyId, kind, fetchImpl);
  const res = await fetchImpl(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: "snippet", id: videoId })}`,
    { headers: { authorization: `Bearer ${access.accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) throw new GrowthAuthError("source_unavailable");
  const { items } = await res.json() as { items?: { snippet?: { channelId?: string } }[] };
  if (!items?.length) throw new GrowthAuthError("not_found");
  if (items[0]!.snippet?.channelId !== access.channel.channelId) throw new GrowthAuthError("wrong_channel");
  return access.channel;
}

async function state(familyId: string, channel: Channel, videoId: string, catalog: Catalog): Promise<LinkState> {
  const row = (await storedRows(familyId, channel, videoId)).get(videoId);
  return linkStateSchema.parse({
    videoId, link: resolve(catalog, channel.kind, videoId, row), version: row?.version ?? 0,
    lessons: [...catalog.lessons.values()].filter(l => l.kind === channel.kind).map(l => ({ id: l.jobId, title: l.title.slice(0, 500), group: l.group, language: l.language }))
      .sort((a, b) => (a.group ?? "").localeCompare(b.group ?? "", "uk") || a.title.localeCompare(b.title, "uk", { numeric: true })),
  });
}
export async function readLink(familyId: string, kind: Kind, videoId: string, fetchImpl: typeof fetch = fetch): Promise<LinkState> {
  if (!GROWTH_FLAGS.links) throw new GrowthAuthError("feature_off");
  const channel = await assertOnChannel(familyId, kind, videoId, fetchImpl);
  return state(familyId, channel, videoId, await readCatalog(familyId));
}

/** Changes only our own note. Nothing is written to YouTube. The database numbers the versions and keeps the journal. */
export async function saveLink(actor: Actor, kind: Kind, videoId: string, input: LinkInput, fetchImpl: typeof fetch = fetch): Promise<LinkState> {
  if (!GROWTH_FLAGS.links) throw new GrowthAuthError("feature_off");
  const { familyId } = actor, channel = await assertOnChannel(familyId, kind, videoId, fetchImpl), catalog = await readCatalog(familyId);
  if (catalog.videos.has(videoId)) throw new GrowthAuthError("version_conflict");
  const lesson = input.target && catalog.lessons.get(input.target.lessonId);
  if (input.target && !lesson) throw new GrowthAuthError("not_found");
  if (lesson && lesson.kind !== kind) throw new GrowthAuthError("wrong_channel");
  const values = {
    item_type: lesson ? input.target!.short ? "short" : lesson.type : null, job_id: lesson?.jobId ?? null, language: lesson?.language ?? null,
    link_method: lesson ? "parent" : "none", changed_by: actor.userId, request_id: randomUUID(),
  };
  const scope = forFamily(familyId);
  if (input.version === 0) {
    const { error } = await scope.insert("growth_videos", { kind, channel_id: channel.channelId, video_id: videoId, ...values });
    if (error) throw new GrowthAuthError(error.code === "23505" ? "version_conflict" : "storage_unavailable");
  } else {
    const { data, error } = await scope.update("growth_videos", values).eq("video_id", videoId).eq("kind", kind).eq("channel_id", channel.channelId).eq("version", input.version).select("version").returns<{ version: number }[]>();
    if (error) throw new GrowthAuthError("storage_unavailable");
    if (!data?.length) throw new GrowthAuthError("version_conflict");
  }
  return state(familyId, channel, videoId, catalog);
}
