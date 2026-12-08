import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { loadDeckImage } from "@/server/decks/visuals";
import { setThumbnail, YouTubeError } from "./client";
import { lessonThumbnail } from "./thumbnail";
import { getYouTubeSettings, updateYouTubeSettings } from "./settings";

/** Bump to draw every video's cover again (D-163 template v1, 2026-12-06). */
export const COVER_VERSION = 2; // 2: brighter v2 cover (Alex 2026-12-08, CTR 0.67%)
/** Alex 2026-12-06: covers on the videos already on the channel too (set by his answer). */
export const COVERS_ON_EXISTING = true; // Alex 2026-12-08: «обкладинки так»

/** The lesson's first real picture (photo, illustration or map), for the right half of the cover. */
export async function lessonPicture(deck: NarratedDeck | undefined) {
  const visual = deck?.generated?.plan?.slides.map(s => s.visual).find(v => v?.path && v.kind !== "none" && v.kind !== "diagram");
  return visual?.path ? loadDeckImage(visual.path).catch(() => undefined) : undefined;
}

/**
 * Draws and sets the cover of one video; remembers it so it is done once per COVER_VERSION.
 * Never throws: a channel that may not set covers (not verified) is remembered and reported once.
 */
export async function applyCover(family: string, access: string, videoId: string, lesson: { title: string; subject: string | null; grade: number | null; deck?: NarratedDeck; chip?: string }) {
  const settings = await getYouTubeSettings(family).catch(() => null);
  if (!settings || settings.covers?.blocked) return false;
  try {
    const jpeg = await lessonThumbnail({ title: lesson.title, subject: lesson.subject, grade: lesson.grade, picture: await lessonPicture(lesson.deck), chip: lesson.chip });
    await setThumbnail(access, videoId, jpeg);
    const fresh = await getYouTubeSettings(family);
    const covers = fresh?.covers?.version === COVER_VERSION ? fresh.covers : { version: COVER_VERSION, done: [] };
    await updateYouTubeSettings(family, { covers: { ...covers, done: [...new Set([...covers.done, videoId])].slice(-1000) } });
    return true;
  } catch (error) {
    console.error(`youtube cover failed for ${videoId}: ${(error as Error).message}`);
    if (error instanceof YouTubeError && error.status === 403) {
      const fresh = await getYouTubeSettings(family);
      await updateYouTubeSettings(family, { covers: { version: COVER_VERSION, done: [], ...fresh?.covers, blocked: "YouTube дозволяє власні обкладинки лише підтвердженим каналам: підтвердьте канал на youtube.com/verify." } });
    }
    return false;
  }
}
