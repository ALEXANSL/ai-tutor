import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { listStudioCourses } from "@/server/studio/courses";
import { CourseList } from "@/components/parent/course-studio/CourseList";
import { PageTitle } from "../ui";

/**
 * D-167 «Майстерня курсів»: one main action (create a course) and the courses with their progress.
 * A course is a Майстерня project with several lessons, so it reuses the same pipeline and project page.
 */
export default async function CourseStudioPage() {
  const { familyId } = await requireParentAccess();
  const courses = await listStudioCourses(familyId).catch(() => null);
  return <div className="mx-auto max-w-6xl">
    <PageTitle>Майстерня курсів</PageTitle>
    <div className="-mt-2 mb-4"><Link href="/parent/studio/new?course=1" className="inline-flex min-h-12 items-center rounded-xl bg-p-primary px-5 text-[15px] font-bold text-white">✨ Створити курс</Link></div>
    <p className="mb-6 max-w-3xl text-sm leading-relaxed text-p-muted">Назви тему й кількість уроків. Майстерня сама складе план, підготує уроки по черзі, перевірить їх і зробить презентації з озвучкою. Можна додати книгу чи свій текст як джерело. Окремі уроки — у <Link href="/parent/studio" className="font-bold text-p-primary">Майстерні ШІ</Link>.</p>
    {courses === null ? <p role="alert" className="rounded-xl border border-p-line p-4 text-sm">Не вдалося завантажити курси. Онови сторінку.</p> : <CourseList courses={courses} />}
  </div>;
}
