import { listDecks } from "@/server/decks/store";
import { listAudioCards } from "@/server/audiobooks/store";
import { SchoolContextSearch } from "@/components/eschool/SchoolContextSearch";
import { schoolSubjectFocus } from "@/server/eschool/subjectFocus";
import { importedLessonHref } from "@/lib/imported-lesson-link";
import { SubjectVideoLessons } from "@/components/child/SubjectVideoLessons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LastLessonHighlight } from "@/components/child/LastLessonHighlight";
import { VideoLessonButton } from "@/components/child/VideoLessonButton";
import { LiteratureV2Search } from "@/components/course-v2/LiteratureV2Search";
import { LiteratureV3Search } from "@/components/course-v2/LiteratureV3Search";
import { MathCourseV2Search } from "@/components/course-v2/MathCourseV2Search";
import { uk } from "@/i18n/uk";
import { requireChild } from "@/server/auth/guards";
import { getLiteratureV2TextbookForSubject } from "@/server/lessons/literatureV2Search";
import { getMathCourseV2TextbookForSubject } from "@/server/lessons/mathCourseV2Search";
import { getSubjectDetail } from "@/server/subjects/queries";
import { studioPublicationsForSubject } from "@/server/studio/links";
import { listSubjectVideos } from "@/server/videos/subject-videos";
import { SubjectTopicFilter, type TopicFilter } from "@/components/child/SubjectTopicFilter";
import { SUBJECT_VIDEO_ROLES } from "@/lib/video-library";
import { isChannelPromo } from "@/lib/content-placement";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const maxDuration = 300;

/** Ready imported lessons and optional videos; no legacy generation fallback. */
export default async function ChildSubjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ school?: string | string[]; show?: string | string[] }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { ctx, profile } = await requireChild();
  const subject = await getSubjectDetail(ctx.familyId, id);
  // VP-52/US-22.3 КП-3: a direct link to a course must 404 the same way an
  // inactive one does when its group has been turned off — `childVisible`
  // carries that effective-visibility rule (identical to `active` for a
  // school subject, which has no group).
  if (!subject || !subject.childVisible) notFound();
  const presentations = await listDecks(ctx.familyId, id).catch(() => []);
  const standalone = presentations.filter(deck => !deck.topicId);
  const publications = await studioPublicationsForSubject(ctx.familyId, subject.id).catch(() => []);
  const extensionTopics = new Set(publications.filter(item => item.baseTopicId).flatMap(item => item.lessons.map(lesson => lesson.topicId)));
  const topics = subject.topics.filter(topic => importedLessonHref(topic) && !extensionTopics.has(topic.id));
  const audioLessons = await listAudioCards(ctx.familyId, subject.id, true).catch(() => []);
  const query = await searchParams;
  const school = query?.school;
  // D-182: videos made to promote the YouTube channel are not for the child.
  const subjectVideos = (await listSubjectVideos(ctx.familyId, subject.id).catch(() => [])).filter(video => !isChannelPromo(video.title));
  const focus = typeof school === "string" ? await schoolSubjectFocus(ctx.familyId, profile.id, subject.id, school, topics).catch(() => null) : null;
  const topicHref = (topic: typeof topics[number]) => {
    const replacement = publications.find(item => item.mode === "revision" && item.baseTopicId === topic.id)?.lessons[0];
    return replacement ? `/literature-v3/${replacement.id}` : importedLessonHref(topic)!;
  };
  const focusedTopics = topics.filter(topic => topic.id === focus?.topicId || focus?.topicIds?.includes(topic.id));
  const ts = uk.child.subject;
  // D-170: what each lesson has, for the quick filters above the list.
  const formats = new Map(topics.map(topic => {
    const has: TopicFilter[] = [];
    if (presentations.some(deck => deck.topicId === topic.id)) has.push("deck");
    if (topic.hasVideoLesson) has.push("video");
    if (audioLessons.some(entry => entry.lessonTopicId === topic.id)) has.push("audio");
    if (publications.some(item => item.mode !== "revision" && item.baseTopicId === topic.id && item.lessons.length)) has.push("extended");
    return [topic.id, has] as const;
  }));
  const count = (key: TopicFilter) => [...formats.values()].filter(has => has.includes(key)).length;
  const filterCounts = { deck: count("deck") + standalone.length, video: count("video") + subjectVideos.length, audio: count("audio"), extended: count("extended") };
  const hasMathCourseV2 = topics.some((t) => t.mathCourseV2LessonId);
  const hasLiteratureV2 = topics.some((t) => t.literatureV2LessonId);
  const hasLiteratureV3 = topics.some((t) => t.literatureV3LessonId);
  const [textbook, literatureTextbook] = await Promise.all([
    hasMathCourseV2 ? getMathCourseV2TextbookForSubject(ctx.familyId, subject.id) : Promise.resolve(null),
    hasLiteratureV2 ? getLiteratureV2TextbookForSubject(ctx.familyId, subject.id) : Promise.resolve(null),
  ]);

  return (
    <div className="px-6 pt-5 pb-10">
      <Link href="/today" className="mb-3 inline-block text-sm font-bold text-muted underline">
        {uk.child.lesson.backToToday}
      </Link>
      <h1 className="mb-4 text-2xl font-extrabold">{subject.name}</h1>
      {focus && <div className="mb-5 rounded-2xl border border-primary bg-surface p-4 text-sm"><p className="font-bold">Зі шкільного щоденника{focus.title ? `: ${focus.title}` : ""}</p><p className="mt-1 text-muted">{focusedTopics.length ? (focusedTopics.length > 1 ? "Тему покривають кілька уроків. Обери матеріал нижче." : (focus.topicId ? "Потрібну тему виділено в списку нижче." : "Є схожий урок за змістом. Перевір, чи він покриває потрібну частину теми.")) : (focus.context && focus.context.state !== "pending" ? "Поки потрібне уточнення відповідності теми готовим урокам за змістом." : "Перевіряємо відповідність теми готовим урокам за змістом.")}</p>{focusedTopics.length > 0 && focus.context?.reason && <p className="mt-1 text-muted">Збіг за змістом: {focus.context.reason}</p>}{!focusedTopics.length && <SchoolContextSearch entryId={focus.entryId} subjectId={subject.id} initial={focus.context} />}{focusedTopics.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{focusedTopics.map(topic => <Link key={topic.id} href={topicHref(topic)} className="inline-flex min-h-12 max-w-full items-center rounded-2xl bg-primary px-4 py-2 font-bold text-white">Відкрити знайдений урок: {topic.title}</Link>)}</div>}<Link href="/school" className="mt-2 ml-3 inline-flex min-h-11 items-center font-bold underline">← До щоденника</Link></div>}
      {hasMathCourseV2 && <MathCourseV2Search subjectId={subject.id} textbook={textbook} />}
      {hasLiteratureV2 && <LiteratureV2Search subjectId={subject.id} textbook={literatureTextbook} />}
      {hasLiteratureV3 && <LiteratureV3Search subjectId={subject.id} />}
      <SubjectTopicFilter counts={filterCounts} total={topics.length} initial={typeof query?.show === "string" ? query.show : undefined}>
      {subjectVideos.length > 0 && <section data-has="video" aria-label="Відео до всього предмета" className="mb-6 space-y-2"><h2 className="text-xl font-bold">⭐ Відео до всього предмета</h2><ul className="grid gap-3 sm:grid-cols-2">{[...subjectVideos].sort((a, b) => Number(a.role === "extra") - Number(b.role === "extra")).map(video => <li key={video.id} className="flex flex-col justify-between gap-3 rounded-2xl border border-line bg-surface p-4"><div><p className="text-xs font-bold uppercase tracking-wide text-primary">{SUBJECT_VIDEO_ROLES[video.role]}</p><p className="mt-1 font-bold leading-snug">{video.title}</p></div><div><VideoLessonButton topicId="" videoId={video.id} title={video.title} label="▶ Дивитись" /></div></li>)}</ul></section>}
      {standalone.length > 0 && <section data-has="deck" className="my-6 space-y-2"><h2 className="text-xl font-bold">Уроки з озвученням</h2>{standalone.map(deck => <Link key={deck.id} className="block rounded-2xl border border-line bg-surface p-4 font-bold text-primary" href={`/presentations/${deck.id}`}>{deck.title} →</Link>)}</section>}
      {topics.length > 0 ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">{ts.topicsSubtitle}</p>
          {topics.map((topic) => (
            <div key={topic.id} data-has={formats.get(topic.id)?.join(" ") ?? ""}>
            <LastLessonHighlight subjectId={subject.id} topicId={topic.id} schoolContext={!!focus} focusRequest={focusedTopics.length === 1 && (focus?.topicId ?? focus?.topicIds?.[0]) === topic.id ? focus!.entryId : undefined}>
              <div className="rounded-[22px] border border-line bg-surface p-4.5">
              <div className="mb-1 flex items-center gap-2">
                <p className="font-bold">{topic.title}</p>

              </div>
              {topic.pageFrom != null && topic.pageTo != null && (
                <p className="mb-3 text-sm text-muted">{ts.pages(topic.pageFrom, topic.pageTo)}</p>
              )}
              {(() => {
                // D-133: one main action; a narrated presentation (the format kids prefer) next to it; the rest folded.
                const decks = presentations.filter(deck => deck.topicId === topic.id);
                const audio = (["explanation", "reading"] as const).flatMap(kind => { const item = audioLessons.find(entry => entry.lessonTopicId === topic.id && (entry.lessonKind ?? "explanation") === kind); return item ? [{ kind, item }] : []; });
                const extended = publications.filter(item => item.mode !== "revision" && item.baseTopicId === topic.id).flatMap(item => item.lessons);
                const more = decks.length - Math.min(decks.length, 1) + audio.length + extended.length + (topic.hasVideoLesson ? 1 : 0);
                return <div className="flex flex-wrap items-center gap-2.5">
                  {decks[0] && <Link href={`/presentations/${decks[0].id}`} className="inline-flex min-h-12 items-center rounded-2xl bg-primary px-5 font-bold text-white">▶ Презентація з озвучкою</Link>}
                  <Link href={topicHref(topic)} className={`inline-flex min-h-12 items-center rounded-2xl px-5 font-bold ${decks.length ? "border-2 border-secondary" : "bg-primary text-white"}`}>{decks.length ? "Текстовий матеріал" : ts.openLesson}</Link>
                  {more > 0 && <details className="basis-full"><summary className="inline-flex min-h-12 cursor-pointer items-center font-bold text-primary">Інші формати ({more})</summary><div className="mt-2 flex flex-wrap gap-2.5">
                    {audio.map(({ kind, item }) => <Link key={kind} href={`/audiobooks/${item.id}`} className="inline-flex min-h-12 items-center rounded-2xl border-2 border-secondary bg-surface px-4 font-bold">{kind === "reading" ? "🎧 Слухати твір" : "🎧 Аудіоурок"}</Link>)}
                    {decks.slice(1).map(deck => <Link key={deck.id} href={`/presentations/${deck.id}`} className="inline-flex min-h-12 items-center rounded-2xl border-2 border-secondary px-4 font-bold">Презентація: {deck.title}</Link>)}
                    {topic.hasVideoLesson && <VideoLessonButton topicId={topic.id} title={topic.title} />}
                    {extended.map(lesson => <Link key={lesson.id} href={`/literature-v3/${lesson.id}`} className="inline-flex min-h-12 items-center rounded-2xl border-2 border-secondary bg-surface px-4 text-sm font-bold">Розширений урок: {lesson.title}</Link>)}
                  </div></details>}
                </div>;
              })()}
              </div>
            </LastLessonHighlight>
            </div>
          ))}
        </div>
      ) : !presentations.length && !subjectVideos.length && (
        <p className="text-sm text-muted">Готових уроків поки немає. Тато ще не додав матеріали цього предмета.</p>
      )}
      </SubjectTopicFilter>
      <SubjectVideoLessons familyId={ctx.familyId} subjectId={subject.id} />
    </div>
  );
}
