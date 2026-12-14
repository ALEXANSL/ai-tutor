import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { deckPromptSection, seededRoute } from "@/server/decks/team";
import { ownerRules } from "@/server/quality/rules";
import { forFamily } from "@/server/db/family-scope";
import { DECK_TYPE, getDeck } from "@/server/decks/store";
import { scheduleDeck } from "@/server/decks/lesson-deck";
import type { NarratedDeck } from "@/lib/narrated-deck";
import {
  AUTHOR_PLAYLIST, AUTHOR_PLAYLIST_ABOUT, completeScript, DIGEST_MAX_SLIDES, DIGEST_MAX_WAIT_MS, DIGEST_MIN_LESSONS, digestPlan,
  type DigestLesson, type DigestScript,
} from "@/lib/youtube-digest";
import { createPlaylist, describePlaylist, myPlaylists, setVideoPrivacy } from "./client";
import { DESCRIPTION_ROLE } from "./describe";
import { getYouTubeSettings, updateYouTubeSettings, type YouTubeSettings } from "./settings";

/**
 * D-162 (Alex 2026-12-06): after new lessons reach the channel, a short «Від автора» video tells
 * families what is new, in its own playlist, with comments open. The video is an ordinary narrated
 * deck (pictures reused from the lessons, the family's voice), so the existing pipeline voices it,
 * renders the MP4 and uploads it. Cost: one short text call (~$0.02) and ~1–2k voice characters.
 */
const ROUTE = {
  primary: { provider: "openai" as const, model: "gpt-5.4" },
  fallback: { provider: "anthropic" as const, model: "claude-opus-5-5" },
  maxTokens: 3000,
};
const schema = z.object({ title: z.string(), intro: z.string(), briefs: z.array(z.string()), outro: z.string() });

type Row = { id: string; payload: NarratedDeck };
const FIRST_DIGEST_FROM = "2026-12-05T12:00:00Z";
/**
 * Alex 2026-12-07 («Терміново перероби відео від автора… помилки озвучки, величезні паузи»):
 * raise this to remake the latest «Від автора» video. The old one is made private at once
 * (never deleted), and a new one about the same lessons is written, voiced with the hearing
 * check and rendered without long silences.
 */
export const AUTHOR_REMAKE = 1;

/** The «Від автора» playlist (found by name or made once, public, with its description). */
export async function authorPlaylist(access: string, familyId: string, settings: YouTubeSettings) {
  if (settings.author?.playlistId) return settings.author.playlistId;
  const found = (await myPlaylists(access)).find(p => p.title.trim().toLowerCase() === AUTHOR_PLAYLIST.toLowerCase());
  const id = found?.id ?? await createPlaylist(access, AUTHOR_PLAYLIST, "public");
  await describePlaylist(access, id, AUTHOR_PLAYLIST, AUTHOR_PLAYLIST_ABOUT).catch(e => console.error(`author playlist description failed: ${(e as Error).message}`));
  const fresh = await getYouTubeSettings(familyId);
  await updateYouTubeSettings(familyId, { author: { covered: [], videos: [], ...fresh?.author, playlistId: id } });
  return id;
}

/** After the upload: remember the video (the keeper never marks it "for kids" or renames it). */
export async function rememberAuthorVideo(familyId: string, videoId: string) {
  const fresh = await getYouTubeSettings(familyId);
  const author = { covered: [], videos: [], ...fresh?.author };
  if (!author.videos.includes(videoId)) await updateYouTubeSettings(familyId, { author: { ...author, videos: [...author.videos, videoId].slice(-500) } });
}

function firstPicture(deck: NarratedDeck) {
  return deck.generated?.plan?.slides.map(s => s.visual).find(v => v?.path && v.kind !== "none" && v.kind !== "diagram");
}

/**
 * Called by the keeper on every run. The first run remembers the lessons that were on the channel
 * before 2026-12-05 12:00 UTC (no video about those). Then, once the oldest new lesson has waited a week
 * (or DIGEST_MIN_LESSONS are on the channel, D-192), it writes the script and queues the video. One video at a time.
 */
export async function planAuthorDigest(familyId: string, access?: string): Promise<"started" | "waiting" | "none"> {
  const settings = await getYouTubeSettings(familyId);
  if (!settings) return "none";
  const { data } = await forFamily(familyId).select("jobs", "id,payload").eq("type", DECK_TYPE).returns<Row[]>();
  const rows = (data ?? []).filter(r => !r.payload.digest);
  const onChannel = rows.filter(r => r.payload.youtube?.state === "ready" && r.payload.youtube.videoId);
  const author = settings.author;
  if (!author) {
    // The lessons of the 2026-12-05 afternoon run and later get the first video (Alex sees it work at once).
    await updateYouTubeSettings(familyId, { author: { covered: onChannel.filter(r => (r.payload.youtube?.at ?? "") < FIRST_DIGEST_FROM).map(r => r.id), videos: [] } });
    return planAuthorDigest(familyId, access);
  }
  if (author.deckId) {
    const current = await getDeck(familyId, author.deckId);
    const done = !current || current.state === "error" || current.video?.state === "error" || ["ready", "error", "held"].includes(current.youtube?.state ?? "");
    if (!done) return "waiting";
  }
  if ((author.remade ?? 0) < AUTHOR_REMAKE) {
    await updateYouTubeSettings(familyId, { author: { ...author, remade: AUTHOR_REMAKE } });
    const last = author.deckId ? await getDeck(familyId, author.deckId) : null;
    const redo = last?.digest ? rows.filter(r => last.digest!.lessons.includes(r.id) && onChannel.includes(r)) : [];
    if (last?.digest && redo.length) {
      const old = last.youtube?.videoId;
      const hidden = old && access ? await setVideoPrivacy(access, old, "private", fetch, false).then(() => true,
        e => { console.error(`old author video not hidden: ${(e as Error).message}`); return false; }) : false;
      const order = new Map(last.digest.lessons.map((id, i) => [id, i]));
      return startDigest(familyId, { ...author, remade: AUTHOR_REMAKE, hidden: [...(author.hidden ?? []), ...(hidden && old ? [old] : [])] },
        redo.sort((a, b) => order.get(a.id)! - order.get(b.id)!), false);
    }
  }
  const covered = new Set(author.covered);
  const fresh = onChannel.filter(r => !covered.has(r.id)).sort((a, b) => (a.payload.youtube?.at ?? "").localeCompare(b.payload.youtube?.at ?? ""));
  if (!fresh.length) return "none";
  const oldest = Date.parse(fresh[0]!.payload.youtube?.at ?? "") || Date.now();
  if (fresh.length < DIGEST_MIN_LESSONS && Date.now() - oldest < DIGEST_MAX_WAIT_MS) return "waiting";

  return startDigest(familyId, author, fresh, true);
}

/** Writes the script about `fresh` lessons and queues the video (one at a time). */
async function startDigest(familyId: string, author: NonNullable<YouTubeSettings["author"]>, fresh: Row[], cover: boolean): Promise<"started"> {
  const { data: subjects } = await forFamily(familyId).select("subjects", "id,name_uk").returns<{ id: string; name_uk: string }[]>();
  const subjectName = new Map((subjects ?? []).map(s => [s.id, s.name_uk]));
  const lessons: DigestLesson[] = fresh.map(r => ({
    id: r.id, title: r.payload.title, subject: subjectName.get(r.payload.subjectId) ?? null, videoId: r.payload.youtube!.videoId!, visual: firstPicture(r.payload),
  }));
  const route = await seededRoute(familyId, DESCRIPTION_ROLE, ROUTE, 90_000);
  const answer = await callStructured(DESCRIPTION_ROLE, {
    system: `${deckPromptSection("youtube_digest")}\n\n${await ownerRules(familyId, ["youtube"])}`,
    prompt: JSON.stringify({
      lessons: lessons.slice(0, DIGEST_MAX_SLIDES).map((l, i) => {
        const plan = fresh[i]!.payload.generated?.plan?.slides ?? [];
        return { title: l.title, subject: l.subject, slides: plan.slice(0, 14).map(s => ({ heading: s.heading, takeaway: s.takeaway })) };
      }),
      total: lessons.length,
      more: Math.max(0, lessons.length - DIGEST_MAX_SLIDES),
    }).slice(0, 40000),
    schema,
  }, { familyId }, { ...defaultRouterDeps, loadRoute: async () => route });
  const script: DigestScript = completeScript(lessons, schema.parse(answer.result));
  const id = randomUUID();
  const deck: NarratedDeck = {
    title: script.title, subjectId: fresh[0]!.payload.subjectId, topicId: null, driveId: "",
    generated: { href: "", wishes: "", plan: digestPlan(lessons, script) },
    state: "processing", revision: 0, slides: [], published: false, error: "",
    youtube: { state: "pending" },
    digest: { lessons: lessons.map(l => l.id), videos: lessons.map(l => l.videoId), title: script.title, intro: script.intro, briefs: script.briefs },
  };
  const inserted = await forFamily(familyId).insert("jobs", { id, type: DECK_TYPE, status: "done", payload: deck });
  if (inserted.error) throw new Error(`«Від автора»: не вдалося зберегти ролик (${inserted.error.message})`);
  const covered = cover ? [...author.covered, ...lessons.map(l => l.id)].slice(-1000) : author.covered;
  await updateYouTubeSettings(familyId, { author: { ...author, covered, deckId: id, at: new Date().toISOString() } });
  await scheduleDeck(familyId, id);
  return "started";
}
