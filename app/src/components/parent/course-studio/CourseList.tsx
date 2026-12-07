import Link from "next/link";
import { studioActive, studioStateLabels } from "@/lib/studio";
import type { StudioCourse } from "@/lib/course-studio";

/** D-169: the courses of the «Майстерня курсів», each with its progress and the list of its lessons. */
export function CourseList({ courses }: { courses: StudioCourse[] }) {
  if (!courses.length) return <section className="rounded-2xl border border-dashed border-p-line bg-p-surface p-7">
    <h2 className="text-xl font-bold">Тут з’являться твої курси</h2>
    <p className="mt-2 max-w-2xl text-sm text-p-muted">Курс — це кілька уроків по порядку на одну тему: наприклад, «Динозаври: від яйця до вимирання» на 8 уроків. Назви тему, а Майстерня складе план і підготує всі уроки.</p>
  </section>;
  return <ul className="grid gap-4 md:grid-cols-2">{courses.map(course => {
    const percent = course.total ? Math.round(course.ready / course.total * 100) : 0;
    return <li key={course.id} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-p-line bg-p-surface p-5">
      <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
        <span className={`rounded-full px-2.5 py-0.5 text-white ${course.state === "failed" || course.state === "needs_changes" ? "bg-p-danger" : course.visible ? "bg-p-success" : "bg-p-primary"}`}>{course.visible ? "Дитина бачить" : studioStateLabels[course.state]}</span>
        {course.subjectName && <span className="text-p-muted">{course.subjectName}</span>}
      </div>
      <h3 className="break-words text-lg font-bold">{course.title}</h3>
      <div>
        <div className="flex justify-between text-sm"><span>Готово уроків: <b>{course.ready} з {course.total}</b></span><span className="text-p-muted">${course.spentUsd.toFixed(2)}</span></div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-p-bg" role="progressbar" aria-label={`Готово ${course.ready} з ${course.total}`} aria-valuemin={0} aria-valuemax={course.total} aria-valuenow={course.ready}><div className="h-full rounded-full bg-p-primary" style={{ width: `${percent}%` }} /></div>
        {studioActive(course.state) && <p className="mt-1.5 text-xs text-p-muted">Майстерня працює сама — сторінку можна закрити.</p>}
      </div>
      {course.lessons.length > 0 && <details className="text-sm"><summary className="min-h-8 cursor-pointer font-bold">План курсу ({course.lessons.length})</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">{course.lessons.map((lesson, index) => <li key={index} className={index < course.ready ? "" : "text-p-muted"}>{lesson}{index < course.ready ? " ✓" : ""}</li>)}</ol>
      </details>}
      <Link href={`/parent/studio/${course.id}`} className="mt-auto inline-flex min-h-11 items-center self-start font-bold text-p-primary">Відкрити курс →</Link>
    </li>;
  })}</ul>;
}
