import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { listVideoLibrary } from "@/server/lessons/videoLessons";
import { listSeries } from "@/server/scenarios/service";
import { orderParagraphs } from "@/lib/paragraph-order";
import { SUBJECT_VIDEO_ROLES, isSafeLink, youtubeEmbed, type ChildVideoItem } from "@/lib/video-library";
import { getYouTubeSettings } from "@/server/youtube/settings";
import { isChannelPromo } from "@/lib/content-placement";

type SubjectRow = { id: string; name_uk: string; kind: string; active: boolean; is_stub: boolean; group_id: string | null; sort_order: number | null };

/**
 * D-170 «Відеотека»: every real video the child may watch, with a category.
 * - uploaded videos to a lesson topic → «Відеоуроки» (school subject) or «Пізнавальні курси» (course);
 * - subject-wide videos (extra/summary) → «Підсумки й додаткові» (or the course category for a course);
 * - finished episodes of children's series from «Майстерня сценаріїв» (a pasted link) → series or cartoons.
 * Only subjects and courses the child can open; presentations stay on the subject page (no duplicate).
 */
export async function listChildVideos(familyId: string): Promise<ChildVideoItem[]> {
  const scope = forFamily(familyId);
  const [videos, subjects, groups, series, youtube] = await Promise.all([
    listVideoLibrary(familyId),
    scope.select("subjects", "id,name_uk,kind,active,is_stub,group_id,sort_order").returns<SubjectRow[]>(),
    scope.select("course_groups", "id,active").returns<{ id: string; active: boolean }[]>(),
    listSeries(familyId).catch(() => []),
    getYouTubeSettings(familyId).catch(() => null),
  ]);
  // D-182: «Від автора» videos are for the YouTube channel (they announce new lessons), never for the child.
  const authorVideos = new Set((youtube?.author?.videos ?? []).map(id => `/embed/${id}?`));
  const isAuthorVideo = (url: string) => { const embed = youtubeEmbed(url); return !!embed && [...authorVideos].some(id => embed.includes(id)); };
  if (subjects.error) throw new Error("Не вдалося прочитати предмети.");
  const activeGroups = new Set((groups.data ?? []).filter(group => group.active).map(group => group.id));
  const open = (subjects.data ?? []).filter(s => s.active && !s.is_stub && (s.kind !== "course" || !s.group_id || activeGroups.has(s.group_id)))
    .sort((a, b) => Number(a.kind === "course") - Number(b.kind === "course") || (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const items: ChildVideoItem[] = [];
  const ownOf = (subjectId: string) => videos.filter(video => video.subjectId === subjectId && !isChannelPromo(video.topicTitle));
  for (const subject of open) {
    const course = subject.kind === "course";
    const own = ownOf(subject.id);
    for (const video of own.filter(v => v.role)) items.push({ id: video.id, source: "file", title: video.topicTitle, group: subject.name_uk, groupId: subject.id, category: course ? "courses" : "subject", note: SUBJECT_VIDEO_ROLES[video.role!], createdAt: video.createdAt });
    const topicVideos = own.filter(v => !v.role);
    for (const video of orderParagraphs(topicVideos, v => v.topicTitle)) items.push({ id: video.id, source: "file", title: video.topicTitle, group: subject.name_uk, groupId: subject.id, category: course ? "courses" : "lessons", note: null, createdAt: video.createdAt });
  }
  for (const { id, series: s } of series) {
    if (s.request.audience !== "kids") continue;
    s.episodes.forEach((episode, index) => {
      if (!episode.videoUrl || !isSafeLink(episode.videoUrl) || isAuthorVideo(episode.videoUrl) || isChannelPromo(episode.title)) return;
      items.push({ id: `${id}:${index}`, source: "link", url: episode.videoUrl, title: episode.title, group: s.request.title, groupId: id, category: s.request.kind === "cartoon" ? "cartoons" : "series", note: `Серія ${index + 1}`, createdAt: s.createdAt });
    });
  }
  return items;
}
