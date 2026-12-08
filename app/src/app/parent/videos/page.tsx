import { SectionTabs } from "@/components/parent/SectionTabs";
import Link from "next/link";
import { VideoLibrary } from "@/components/parent/videos/VideoLibrary";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { listVideoLibrary } from "@/server/lessons/videoLessons";
import { PageTitle } from "../ui";
import { videoTopicCatalog } from "@/server/videos/topic-catalog";
import { VideoTopicCatalog } from "@/components/parent/videos/VideoTopicCatalog";
import { listUnattachedVideos } from "@/server/videos/unattached";
import { UnattachedVideos } from "@/components/parent/videos/UnattachedVideos";
import { VIDEO_TOPIC_FILTERS, type VideoTopicFilter } from "@/lib/video-catalog";

export default async function VideoLibraryPage({ searchParams }: { searchParams: Promise<{ subject?: string; show?: string }> }) {
  const { subject, show } = await searchParams;
  const filter: VideoTopicFilter = show && show in VIDEO_TOPIC_FILTERS ? show as VideoTopicFilter : "need";
  const { familyId } = await requireParentAccess();
  const [videos, timeZone, topics, loose] = await Promise.all([listVideoLibrary(familyId).catch(() => null), getFamilyTimezone(forFamily(familyId)), videoTopicCatalog(familyId).catch(() => null), listUnattachedVideos(familyId).catch(() => [])]);
  return <div className="mx-auto max-w-6xl"><SectionTabs section="library" /><PageTitle action={<Link href="/parent/studio?tab=video" className="inline-flex min-h-11 items-center rounded-xl bg-p-primary px-4 text-sm font-bold text-white">Додати відео</Link>}>Відеотека</PageTitle><UnattachedVideos files={loose} timeZone={timeZone} />{topics && <VideoTopicCatalog rows={topics} filter={filter} />}<h2 className="mb-2 text-xl font-bold">Завантажені відеофайли</h2><p className="mb-6 max-w-2xl text-sm leading-relaxed text-p-muted">Усі завантажені відео до предметів і курсів. Заміна або видалення відео не змінює текстовий урок.</p>{videos ? <VideoLibrary videos={videos} timeZone={timeZone} initialSubjectId={subject} /> : <p role="alert" className="rounded-2xl border border-p-line bg-p-surface p-5 text-sm">Не вдалося завантажити відеотеку. Онови сторінку, щоб спробувати ще раз.</p>}</div>;
}
