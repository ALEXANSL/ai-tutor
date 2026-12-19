import Link from "next/link";
import { studioActive } from "@/lib/studio";
import { courseStatusTone, moduleSummary } from "@/lib/course-status";
import { CourseManageActions } from "./CourseManageActions";
import type { CourseAudience, StudioCourse } from "@/lib/course-studio";
import { makeEnglishVersionAction } from "@/app/actions/course-studio";
import { PendingButton } from "@/components/parent/PendingButton";
import { CourseLanguageBadge } from "./CourseLanguage";

const EMPTY = {
  child: { title: "Тут з’являться курси для дітей", text: "Курс — це кілька уроків по порядку на одну тему: наприклад, «Динозаври: від яйця до вимирання» на 8 уроків. Назви тему, а Майстерня складе план і підготує всі уроки." },
  adult: { title: "Тут з’являться курси для дорослих", text: "Наприклад, «Бізнес-аналіз з нуля» на 10 уроків або курс за твоєю книгою. Обери мову: українська, англійська чи обидві — англійська версія готується окремим курсом англійською." },
};

/** D-169/D-200: the courses of one flow of the «Майстерня курсів», each with its progress and lessons. */
export function CourseList({ courses, audience = "child" }: { courses: StudioCourse[]; audience?: CourseAudience }) {
  if (!courses.length) return <section className="rounded-2xl border border-dashed border-p-line bg-p-surface p-7">
    <h2 className="text-xl font-bold">{EMPTY[audience].title}</h2>
    <p className="mt-2 max-w-2xl text-sm text-p-muted">{EMPTY[audience].text}</p>
  </section>;
  const titles = new Map(courses.map(course => [course.id, course.title]));
  // D-235: the English version stands right after its Ukrainian course, so the pair is seen together.
  const paired = pairVersions(courses);
  const active = paired.filter(course => !course.archived), archived = paired.filter(course => course.archived);
  const card = (course: StudioCourse) => {
    const m = course.moduleCounts;
    const ready = m ? m.ready : course.ready, total = m ? m.total : course.total;
    const percent = total ? Math.round(ready / total * 100) : 0;
    const adult = course.audience === "adult";
    return <li key={course.id} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-p-line bg-p-surface p-5">
      <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
        <span role="status" className={`rounded-full px-2.5 py-0.5 ${courseStatusTone[course.status.key]}`}>{course.status.label}</span>
        {adult && <CourseLanguageBadge language={course.language} />}
        {course.subjectName && !adult && <span className="text-p-muted">{course.subjectName}</span>}
      </div>
      <h3 className="break-words text-lg font-bold">{course.title}</h3>
      {course.versionOf && <p className="-mt-2 text-xs text-p-muted">Англійська версія курсу {titles.has(course.versionOf) ? <a href={`#course-${course.versionOf}`} className="font-bold text-p-primary">«{titles.get(course.versionOf)}»</a> : ""}</p>}
      <div>
        <div className="flex justify-between gap-2 text-sm"><span>{m ? <>Модулі: <b>{moduleSummary(m)}</b></> : <>Готово уроків: <b>{ready} з {total}</b></>}</span><span className="text-p-muted">${course.spentUsd.toFixed(2)}</span></div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-p-bg" role="progressbar" aria-label={`Готово ${ready} з ${total}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={ready}><div className="h-full rounded-full bg-p-primary" style={{ width: `${percent}%` }} /></div>
        {(studioActive(course.state) || course.status.key === "preparing") && <p className="mt-1.5 text-xs text-p-muted">Майстерня працює сама — сторінку можна закрити.</p>}
        {course.status.key === "draft" && <p className="mt-1.5 text-xs text-p-muted">Нічого не готується, доки ти не погодиш план. Відкрий курс, щоб змінити план і запустити, або відправ чернетку в архів чи видали.</p>}
      </div>
      {course.lessons.length > 0 && <details className="text-sm"><summary className="min-h-8 cursor-pointer font-bold">План курсу ({course.lessons.length})</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">{course.lessons.map((lesson, index) => <li key={index} className={index < course.ready || m ? "" : "text-p-muted"}>{lesson}{!m && index < course.ready ? " ✓" : ""}</li>)}</ol>
      </details>}
      {course.englishId && <p className="text-sm">🇬🇧 Англійська версія: {titles.has(course.englishId) ? <a href={`#course-${course.englishId}`} className="font-bold text-p-primary">«{titles.get(course.englishId)}»</a> : "готується"}</p>}
      {!course.englishId && course.englishPending && <p className="text-sm text-p-muted">🇬🇧 Англійська версія почнеться сама, щойно план цього курсу пройде перевірку.</p>}
      <div className="mt-auto flex flex-wrap items-center gap-4">
        <Link id={`course-${course.id}`} href={`/parent/studio/${course.id}?from=${encodeURIComponent(`/parent/course-studio?for=${adult ? "adults" : "kids"}`)}`} className="inline-flex min-h-11 items-center font-bold text-p-primary">{course.status.key === "draft" ? "✏️ Переглянути й змінити план →" : "Відкрити курс →"}</Link>
        {course.canMakeEnglish && !course.englishPending && <form action={makeEnglishVersionAction}>
          <input type="hidden" name="projectId" value={course.id} />
          <PendingButton pending="Запускаю…" hint={null} className="inline-flex min-h-11 items-center rounded-xl border border-p-line px-4 text-sm font-bold text-p-primary">🇬🇧 Зробити англійську версію</PendingButton>
        </form>}
      </div>
      {(course.archived || !studioActive(course.state)) && <CourseManageActions id={course.id} kind="course" title={course.title} archived={course.archived} />}
    </li>;
  };
  return <>
    {active.length > 0 ? <ul className="grid gap-4 md:grid-cols-2">{active.map(card)}</ul> : <p className="text-sm text-p-muted">Усі курси цього розділу — в архіві.</p>}
    {archived.length > 0 && <details className="mt-8"><summary className="min-h-11 cursor-pointer text-lg font-bold">Архів ({archived.length})</summary>
      <p className="mb-3 text-sm text-p-muted">Курси в архіві нічого не готують і не витрачають. Їх можна повернути або видалити.</p>
      <ul className="grid gap-4 md:grid-cols-2">{archived.map(card)}</ul></details>}
  </>;
}

/** D-235: each English version goes right after its Ukrainian course; the rest keeps its order. */
export function pairVersions<T extends { id: string; versionOf: string | null }>(courses: T[]): T[] {
  const ids = new Set(courses.map(course => course.id));
  const versions = new Map<string, T[]>();
  for (const course of courses) if (course.versionOf && ids.has(course.versionOf)) versions.set(course.versionOf, [...versions.get(course.versionOf) ?? [], course]);
  return courses.flatMap(course => course.versionOf && ids.has(course.versionOf) ? [] : [course, ...versions.get(course.id) ?? []]);
}
