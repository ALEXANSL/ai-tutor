import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { loadDeckImage } from "@/server/decks/visuals";
import { setThumbnail, YouTubeError } from "./client";
import { handCoverOf } from "./hand-covers";
import { lessonThumbnail } from "./thumbnail";
import { getYouTubeSettings, updateYouTubeSettings, type YouTubeSettings } from "./settings";

/** Bump to draw every video's cover again (D-163 template v1, 2026-12-06). */
export const COVER_VERSION = 2; // 2: brighter v2 cover (Alex 2026-12-08, CTR 0.67%)
/** Alex 2026-12-06: covers on the videos already on the channel too (set by his answer). */
export const COVERS_ON_EXISTING = true; // Alex 2026-12-08: «обкладинки так»

/** D-208: bump to draw the covers of literature videos once more (work name, a scene of the work). */
export const LITERATURE_COVER_VERSION = 1;
export const isLiterature = (subject: string | null | undefined) => /літератур/iu.test(subject ?? "");

/** The lesson's first real picture (photo, illustration or map), for the right half of the cover.
 * D-208: in a literature lesson a scene of the work (the picture of its first reading slide) comes
 * first — a cover with the author's portrait or name was clicked 0.6–0.7 % of the time. */
export async function lessonPicture(deck: NarratedDeck | undefined) {
  const slides = deck?.generated?.plan?.slides ?? [];
  const real = (v: (typeof slides)[number]["visual"]) => !!v?.path && v.kind !== "none" && v.kind !== "diagram" && v.kind !== "map";
  const scene = slides.find(s => s.reading && real(s.visual))?.visual;
  const visual = scene ?? slides.map(s => s.visual).find(v => v?.path && v.kind !== "none" && v.kind !== "diagram");
  return visual?.path ? loadDeckImage(visual.path).catch(() => undefined) : undefined;
}

/** Series episodes published before this keep the cover they have: it was picked by hand or by Pictory and shows
 * the real characters. Newer episodes get ours. */
const SERIES_COVERS_SINCE = Date.parse("2026-12-22T00:00:00Z");
export const seriesCoverWanted = (publishedAt: string | undefined) => !!publishedAt && Date.parse(publishedAt) >= SERIES_COVERS_SINCE;

const COVER_RETRY_MS = 20 * 60 * 60 * 1000;
/** The refusal still in force, or null. It expires: before 2026-12-23 one refusal (even a spent daily quota)
 * stopped every new cover for good, while the channel could set them. */
export function coversBlocked(settings: Pick<YouTubeSettings, "covers"> | null | undefined, now = Date.now()) {
  const c = settings?.covers;
  return c?.blocked && c.blockedAt && now - Date.parse(c.blockedAt) < COVER_RETRY_MS ? c.blocked : null;
}

/** Remembers a cover that is on YouTube (and that covers work again). */
export async function coverDone(family: string, videoId: string) {
  const fresh = await getYouTubeSettings(family);
  const done = fresh?.covers?.version === COVER_VERSION ? fresh.covers.done : [];
  await updateYouTubeSettings(family, { covers: { version: COVER_VERSION, done: [...new Set([...done, videoId])].slice(-1000) } });
}

/** Only a real refusal pauses covers for a day; a spent quota or a network error is simply tried in the next run. */
export async function coverFailed(family: string, error: unknown) {
  if (!(error instanceof YouTubeError) || error.status !== 403 || error.code === "quota") return;
  const fresh = await getYouTubeSettings(family);
  await updateYouTubeSettings(family, { covers: { version: COVER_VERSION, done: [], ...fresh?.covers, blockedAt: new Date().toISOString(), blocked: "YouTube дозволяє власні обкладинки лише підтвердженим каналам: підтвердьте канал на youtube.com/verify." } });
}

/**
 * Draws and sets the cover of one video; remembers it so it is done once per COVER_VERSION.
 * Never throws: a channel that may not set covers (not verified) is remembered and reported once.
 */
export async function applyCover(family: string, access: string, videoId: string, lesson: { title: string; subject: string | null; grade: number | null; deck?: NarratedDeck; chip?: string }) {
  const settings = await getYouTubeSettings(family).catch(() => null);
  if (!settings || coversBlocked(settings)) return false;
  try {
    const jpeg = await handCoverOf(videoId, lesson.grade) ?? await lessonThumbnail({ title: lesson.title, subject: lesson.subject, grade: lesson.grade, picture: await lessonPicture(lesson.deck), chip: lesson.chip });
    await setThumbnail(access, videoId, jpeg);
    await coverDone(family, videoId);
    return true;
  } catch (error) {
    console.error(`youtube cover failed for ${videoId}: ${(error as Error).message}`);
    await coverFailed(family, error);
    return false;
  }
}
