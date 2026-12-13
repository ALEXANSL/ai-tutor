import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { ttlCache } from "@/server/cache/ttl";
import { DECK_TYPE } from "./store";
import { DECK_IMAGE_BUCKET } from "./visuals";

type Visual = { path?: string; kind?: string } | null;
type CoverRow = { id: string; cover: string | null };

/** Signed links live an hour; the list is reused for ten minutes, so a link never expires on screen. */
const SIGNED_TTL_S = 3600;
const covers = ttlCache<Record<string, string>>(10 * 60_000);

/** The picture a lesson card shows: the first real illustration of the deck (a map only when nothing else exists). */
export function coverPath(visuals: Visual[]): string | null {
  const usable = visuals.filter((visual): visual is { path: string; kind?: string } => !!visual?.path && visual.kind !== "none");
  return (usable.find(visual => visual.kind !== "map") ?? usable[0])?.path ?? null;
}

/**
 * Lesson cards on the child's subject page: deck id → picture link, for the published
 * presentations of one subject. Reads only the first four slides' picture paths, never the
 * whole deck. A missing picture or a storage error simply leaves the card on its colour cover.
 */
export function publishedDeckCovers(family: string, subjectId: string): Promise<Record<string, string>> {
  return covers.get(`${family}:${subjectId}`, async () => {
    const scope = forFamily(family);
    // D-191: the cover path is kept in the small `deck_card` summary (first four slides, coverPath() rule).
    const { data, error } = await scope.select("jobs", "id,cover:deck_card->>cover4")
      .eq("type", DECK_TYPE).eq("deck_card->>published", "true").eq("deck_card->>state", "ready").eq("deck_card->>subjectId", subjectId)
      .returns<CoverRow[]>();
    if (error) throw new Error("Не вдалося прочитати обкладинки уроків.");
    const paths = new Map<string, string>();
    for (const row of data ?? []) if (row.cover) paths.set(row.id, row.cover);
    if (!paths.size) return {};
    const { data: signed } = await scope.client.storage.from(DECK_IMAGE_BUCKET).createSignedUrls([...new Set(paths.values())], SIGNED_TTL_S);
    const byPath = new Map((signed ?? []).flatMap(entry => entry.path && entry.signedUrl ? [[entry.path, entry.signedUrl] as const] : []));
    return Object.fromEntries([...paths].flatMap(([id, path]) => byPath.has(path) ? [[id, byPath.get(path)!]] : []));
  });
}
