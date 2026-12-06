import { orderParagraphs } from "@/lib/paragraph-order";
import { listChildVideoLibrary } from "@/server/lessons/videoLessons";
import { VideoLessonButton } from "./VideoLessonButton";

/** «🎬 Відео» in the child's library: only real videos (made in Pictory or uploaded by dad), by
 * subject, then courses and educational videos. A video opens in the usual video player. */
export async function ChildVideoLibrary({ familyId }: { familyId: string }) {
  const groups = await listChildVideoLibrary(familyId).catch(() => null);
  return <section id="videos" aria-label="Відео" className="scroll-mt-20">
    <h2 className="mb-1 text-xl font-extrabold">🎬 Відео</h2>
    <p className="mb-4 text-muted">Справжні відеоуроки до тем і курсів.</p>
    {!groups ? <p role="status" className="text-muted">Не вдалося завантажити відео. Онови сторінку.</p>
      : !groups.length ? <p className="text-muted">Тато ще не додав відео.</p>
        : <div className="space-y-5">{groups.map(group => <div key={group.subjectId}>
          <h3 className="mb-2 text-lg font-bold">{group.course ? "📘 " : ""}{group.subject}</h3>
          <ul className="grid gap-3 sm:grid-cols-2">{orderParagraphs(group.videos, video => video.topicTitle).map(video =>
            <li key={video.id} className="flex flex-col justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
              <span className="text-[17px] font-bold leading-snug">{video.topicTitle}</span>
              <VideoLessonButton topicId={video.topicId} videoId={video.id} title={video.topicTitle} />
            </li>)}</ul>
        </div>)}</div>}
  </section>;
}
