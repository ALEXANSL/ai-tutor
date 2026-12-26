import { listDecks } from "@/server/decks/store";
import { listAudioCards } from "@/server/audiobooks/store";
import { SchoolContextSearch } from "@/components/eschool/SchoolContextSearch";
import { schoolSubjectFocus } from "@/server/eschool/subjectFocus";
import { importedLessonHref } from "@/lib/imported-lesson-link";
import { SubjectVideoLessons } from "@/components/child/SubjectVideoLessons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasTools, SubjectToolCards } from "@/components/child/SubjectToolCards";
import { LastLessonHighlight } from "@/components/child/LastLessonHighlight";
import { LessonCard, type LessonFormat } from "@/components/child/LessonCard";
import { publishedDeckCovers } from "@/server/decks/covers";
import { subjectBrand } from "@/lib/subject-brand";
import { SubjectIcon } from "@/components/brand/SubjectIcon";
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
  const [presentations, covers] = await Promise.all([
    listDecks(ctx.familyId, id).catch(() => []),
    publishedDeckCovers(ctx.familyId, id).catch(() => ({} as Record<string, string>)),
  ]);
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
  const brand = subjectBrand(subject.name);
  // Alex 2026-12-18: cards looked giant on a computer (the 3-column step never applied, so a wide
  // screen showed two half-screen cards). Now as many ~16rem cards per row as fit: one on a phone,
  // two on a tablet held upright, four to six on a computer.
  const grid = "grid gap-3 sm:gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))]";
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
      <header className="mb-5 flex items-center gap-3.5 rounded-3xl border-b-4 px-4 py-3.5" style={{ background: `color-mix(in srgb, ${brand.color} 14%, var(--surface))`, borderColor: brand.color }}>
        <SubjectIcon icon={brand.icon} color={brand.color} className="h-14 w-14 flex-none" />
        <h1 className="text-2xl font-extrabold leading-tight">{subject.name}</h1>
      </header>
      {focus && <div className="mb-5 rounded-2xl border border-primary bg-surface p-4 text-sm"><p className="font-bold">Зі шкільного щоденника{focus.title ? `: ${focus.title}` : ""}</p><p className="mt-1 text-muted">{focusedTopics.length ? (focusedTopics.length > 1 ? "Тему покривають кілька уроків. Обери матеріал нижче." : (focus.topicId ? "Потрібну тему виділено в списку нижче." : "Є схожий урок за змістом. Перевір, чи він покриває потрібну частину теми.")) : (focus.context && focus.context.state !== "pending" ? "Поки потрібне уточнення відповідності теми готовим урокам за змістом." : "Перевіряємо відповідність теми готовим урокам за змістом.")}</p>{focusedTopics.length > 0 && focus.context?.reason && <p className="mt-1 text-muted">Збіг за змістом: {focus.context.reason}</p>}{!focusedTopics.length && <SchoolContextSearch entryId={focus.entryId} subjectId={subject.id} initial={focus.context} />}{focusedTopics.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{focusedTopics.map(topic => <Link key={topic.id} href={topicHref(topic)} className="inline-flex min-h-12 max-w-full items-center rounded-2xl bg-primary px-4 py-2 font-bold text-white">Відкрити знайдений урок: {topic.title}</Link>)}</div>}<Link href="/school" className="mt-2 ml-3 inline-flex min-h-11 items-center font-bold underline">← До щоденника</Link></div>}
      {subject.kind === "school_subject" && hasTools(brand.icon) && <SubjectToolCards subject={brand.icon} />}
      {hasMathCourseV2 && <MathCourseV2Search subjectId={subject.id} textbook={textbook} />}
      {hasLiteratureV2 && <LiteratureV2Search subjectId={subject.id} textbook={literatureTextbook} />}
      {hasLiteratureV3 && <LiteratureV3Search subjectId={subject.id} />}
      <SubjectTopicFilter counts={filterCounts} total={topics.length} initial={typeof query?.show === "string" ? query.show : undefined}>
      {subjectVideos.length > 0 && <section data-has="video" aria-label="Відео до всього предмета" className="mb-7"><h2 className="mb-3 text-xl font-bold">⭐ Відео до всього предмета</h2><ul className={grid}>{[...subjectVideos].sort((a, b) => Number(a.role === "extra") - Number(b.role === "extra")).map(video => <li key={video.id} className="min-w-0"><LessonCard title={video.title} subjectName={subject.name} note={SUBJECT_VIDEO_ROLES[video.role]} formats={[{ kind: "video", topicId: "", videoId: video.id, title: video.title }]} /></li>)}</ul></section>}
      {standalone.length > 0 && <section data-has="deck" aria-label="Уроки з озвученням" className="mb-7"><h2 className="mb-3 text-xl font-bold">Уроки з озвученням</h2><ul className={grid}>{standalone.map(deck => <li key={deck.id} className="min-w-0"><LessonCard title={deck.title} subjectName={subject.name} cover={covers[deck.id]} formats={[{ kind: "deck", href: `/presentations/${deck.id}` }]} /></li>)}</ul></section>}
      {topics.length > 0 ? (
        <section aria-label="Уроки">
          <p className="mb-3 text-sm text-muted">{ts.topicsSubtitle}</p>
          <ul className={grid}>
          {topics.map((topic) => {
            // D-188: a card per lesson; the narrated presentation (the format kids prefer) is the main button, every other format a chip.
            const decks = presentations.filter(deck => deck.topicId === topic.id);
            const audio = (["explanation", "reading"] as const).flatMap(kind => { const item = audioLessons.find(entry => entry.lessonTopicId === topic.id && (entry.lessonKind ?? "explanation") === kind); return item ? [{ kind, item }] : []; });
            const extended = publications.filter(item => item.mode !== "revision" && item.baseTopicId === topic.id).flatMap(item => item.lessons);
            const cardFormats: LessonFormat[] = [
              ...decks.slice(0, 1).map(deck => ({ kind: "deck" as const, href: `/presentations/${deck.id}` })),
              { kind: "text", href: topicHref(topic) },
              ...(topic.hasVideoLesson ? [{ kind: "video" as const, topicId: topic.id, title: topic.title }] : []),
              ...audio.map(({ kind, item }) => ({ kind: "audio" as const, href: `/audiobooks/${item.id}`, reading: kind === "reading" })),
              ...decks.slice(1).map(deck => ({ kind: "deck" as const, href: `/presentations/${deck.id}`, label: deck.title })),
              ...extended.map(lesson => ({ kind: "extended" as const, href: `/literature-v3/${lesson.id}`, title: lesson.title })),
            ];
            const cover = decks.map(deck => covers[deck.id]).find(Boolean) ?? null;
            return (
              <li key={topic.id} data-has={formats.get(topic.id)?.join(" ") ?? ""} className="flex min-w-0">
                <LastLessonHighlight subjectId={subject.id} topicId={topic.id} schoolContext={!!focus} className="flex w-full min-w-0" focusRequest={focusedTopics.length === 1 && (focus?.topicId ?? focus?.topicIds?.[0]) === topic.id ? focus!.entryId : undefined}>
                  <LessonCard title={topic.title} subjectName={subject.name} cover={cover} note={topic.pageFrom != null && topic.pageTo != null ? ts.pages(topic.pageFrom, topic.pageTo) : null} formats={cardFormats} />
                </LastLessonHighlight>
              </li>
            );
          })}
          </ul>
        </section>
      ) : !presentations.length && !subjectVideos.length && (
        <p className="text-sm text-muted">Готових уроків поки немає. Тато ще не додав матеріали цього предмета.</p>
      )}
      </SubjectTopicFilter>
      <SubjectVideoLessons familyId={ctx.familyId} subjectId={subject.id} />
    </div>
  );
}
