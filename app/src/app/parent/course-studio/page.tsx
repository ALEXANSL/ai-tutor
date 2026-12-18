import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { listStudioCourses } from "@/server/studio/courses";
import { listStudioFormDrafts } from "@/server/studio/drafts";
import { CourseList } from "@/components/parent/course-studio/CourseList";
import { CourseAudienceTabs, COURSE_FLOWS as FLOWS } from "@/components/parent/course-studio/CourseAudienceTabs";
import { ADULT_CHANNEL, courseAudienceParam } from "@/lib/course-studio";
import { CourseManageActions } from "@/components/parent/course-studio/CourseManageActions";
import { PageTitle } from "../ui";


/**
 * D-169 «Майстерня курсів», split into two flows by D-200: courses for children and for adults.
 * A course is a Майстерня project with several lessons, so it reuses the same pipeline and project page.
 */
export default async function CourseStudioPage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const { familyId } = await requireParentAccess();
  const audience = courseAudienceParam((await searchParams).for);
  const flow = FLOWS[audience];
  const [all, drafts] = await Promise.all([listStudioCourses(familyId).catch(() => null), listStudioFormDrafts(familyId).catch(() => [])]);
  const courses = all?.filter(course => course.audience === audience) ?? null;
  // Saved but not launched courses: the parent can still change everything before preparation starts.
  const allDrafts = drafts.filter(d => !d.projectId && d.values.mode === "course" && d.values.lessonCount > 1 && (d.values.audience === "adult") === (audience === "adult"));
  // D-227: an unlaunched draft can be edited, archived or deleted; archived ones fold away.
  const courseDrafts = allDrafts.filter(d => !d.archived), archivedDrafts = allDrafts.filter(d => d.archived);
  const draftCard = (d: typeof allDrafts[number]) => <li key={d.id} className="flex flex-col gap-2 rounded-2xl border border-dashed border-p-line bg-p-surface p-5">
    <span className="flex flex-wrap items-center gap-2 text-xs font-bold"><span className="rounded-full border border-dashed border-p-primary px-2.5 py-0.5 text-p-primary">{d.archived ? "В архіві" : "Чернетка"}</span><span className="text-p-muted">уроків: {d.values.lessonCount}</span></span>
    <h3 className="break-words text-lg font-bold">{d.values.title || "Без назви"}</h3>
    {d.values.idea && <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-p-muted">{d.values.idea.slice(0, 300)}</p>}
    <Link href={`/parent/studio/new?draft=${d.id}`} className="mt-auto inline-flex min-h-11 items-center self-start font-bold text-p-primary">✏️ Змінити й запустити →</Link>
    <CourseManageActions id={d.id} kind="draft" title={d.values.title || "Без назви"} archived={!!d.archived} />
  </li>;
  return <div className="mx-auto max-w-6xl">
    <PageTitle>Майстерня курсів</PageTitle>
    <CourseAudienceTabs audience={audience} />
    <div className="mb-4"><Link href={flow.create} className="inline-flex min-h-12 items-center rounded-xl bg-p-primary px-5 text-[15px] font-bold text-white">{flow.button}</Link></div>
    <p className="mb-6 max-w-3xl text-sm leading-relaxed text-p-muted">{flow.intro} {audience === "adult"
      ? <>Готові курси підуть на канал <a href={ADULT_CHANNEL.url} target="_blank" rel="noreferrer" className="font-bold text-p-primary">{ADULT_CHANNEL.handle}</a> (викладання туди — наступний етап).</>
      : <>Окремі уроки — у <Link href="/parent/studio" className="font-bold text-p-primary">Майстерні ШІ</Link>.</>}</p>
    {courseDrafts.length > 0 && <section className="mb-8" aria-label="Чернетки курсів">
      <h2 className="mb-1 text-xl font-bold">Чернетки — ще не запущено</h2>
      <p className="mb-3 text-sm text-p-muted">Тут можна змінити тему, кількість уроків, побажання чи джерела. Нічого не витрачається, доки не натиснеш «Запустити підготовку».</p>
      <ul className="grid gap-4 md:grid-cols-2">{courseDrafts.map(draftCard)}</ul>
    </section>}
    {courses === null ? <p role="alert" className="rounded-xl border border-p-line p-4 text-sm">Не вдалося завантажити курси. Онови сторінку.</p> : <CourseList courses={courses} audience={audience} />}
    {archivedDrafts.length > 0 && <details className="mt-8"><summary className="min-h-11 cursor-pointer text-lg font-bold">Чернетки в архіві ({archivedDrafts.length})</summary>
      <ul className="mt-3 grid gap-4 md:grid-cols-2">{archivedDrafts.map(draftCard)}</ul></details>}
  </div>;
}
