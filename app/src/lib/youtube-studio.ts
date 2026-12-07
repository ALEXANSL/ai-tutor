import { playlistTitle } from "./youtube-metadata";

/** D-167 «Майстерня YouTube»: one finished lesson video and where it stands on the way to the channel. */
export interface StudioVideo {
  id: string; subjectId: string; title: string; state: string; video?: string | null; videoAt?: string | null;
  published?: string | boolean | null; youtube?: string | null; youtubeVideo?: string | null; youtubeVideoAt?: string | null;
  youtubeError?: string | null; digestTitle?: string | null;
}
export interface YouTubeStudioLists {
  attention: (StudioVideo & { why: string; canRetry: boolean })[];
  queue: StudioVideo[];
  onChannel: StudioVideo[];
  author: StudioVideo[];
}

const isPublished = (v: StudioVideo) => v.published === true || v.published === "true";
export const staleOnChannel = (v: StudioVideo) => v.youtube === "ready" && !!v.youtubeVideoAt && !!v.videoAt && v.youtubeVideoAt !== v.videoAt;

/** Sorts the videos (newest first, as given) into the studio's lists. */
export function youtubeStudioLists(videos: StudioVideo[]): YouTubeStudioLists {
  const out: YouTubeStudioLists = { attention: [], queue: [], onChannel: [], author: [] };
  for (const v of videos) {
    if (v.digestTitle) { if (v.youtube === "ready" && v.youtubeVideo) out.author.push(v); continue; }
    if (v.state !== "ready") continue;
    if (v.youtube === "held") out.attention.push({ ...v, why: "Рецензент затримав урок — причини на сторінці уроку.", canRetry: v.video === "ready" });
    else if (v.youtube === "error") out.attention.push({ ...v, why: v.youtubeError || "Не вдалося викласти на YouTube.", canRetry: v.video === "ready" });
    else if (staleOnChannel(v)) out.attention.push({ ...v, why: "На каналі стара версія, нова ще не викладена.", canRetry: v.video === "ready" });
    if (v.youtube === "ready" && v.youtubeVideo) out.onChannel.push(v);
    else if (v.youtube === "pending" || (!v.youtube && isPublished(v))) out.queue.push(v);
  }
  return out;
}

export interface StudioPlaylist { id: string; title: string }
/** Playlists the keeper made, by grade ("grade:subjectId" keys); a key without a grade goes under 0. */
export function playlistsByGrade(playlists: Record<string, string>, subjectName: (id: string) => string | undefined): { grade: number; items: StudioPlaylist[] }[] {
  const groups = new Map<number, StudioPlaylist[]>();
  for (const [key, id] of Object.entries(playlists)) {
    const [gradeText, subjectId] = key.includes(":") ? key.split(":") : ["", key];
    const name = subjectId ? subjectName(subjectId) : undefined;
    if (!name || !id) continue;
    const grade = Number(gradeText) || 0;
    const list = groups.get(grade) ?? [];
    list.push({ id, title: playlistTitle(name, grade || null) });
    groups.set(grade, list);
  }
  return [...groups].sort(([a], [b]) => b - a).map(([grade, items]) => ({ grade, items: items.sort((a, b) => a.title.localeCompare(b.title, "uk")) }));
}
