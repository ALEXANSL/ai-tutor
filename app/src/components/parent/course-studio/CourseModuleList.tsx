import Link from "next/link";
import { remakeCourseModuleAction, remarkCourseModuleAction } from "@/app/actions/course-studio";
import { ModuleRemark } from "./ModuleRemark";
import { moduleStateLabels, moduleStateTone } from "@/lib/course-status";
import type { ModuleCard } from "@/server/studio/course-manage";
import { COURSE_LESSON_ESTIMATE_USD } from "@/lib/course-studio";
import { withReturnTo } from "@/lib/return-to";
import { parentButton, parentInput } from "@/app/parent/ui";

/**
 * D-227 (Alex 2026-12-18: «не клацати на лінк щоб побачити статус модуля»; «переробити конкретний модуль,
 * навіть якщо він вже готовий і озвучений»): every module of the course with its state, and a remake
 * with the parent's remarks right here. The ready version comes back if the remake is stopped.
 */
export function CourseModuleList({ projectId, modules, back }: { projectId: string; modules: ModuleCard[]; back: string }) {
  return <section aria-label="Модулі курсу" className="mb-5 rounded-2xl border border-p-line bg-p-surface p-4">
    <h2 className="text-base font-bold">Модулі курсу</h2>
    <ol className="mt-2 divide-y divide-p-line">{modules.map(card => <li key={card.id} className="py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-p-muted">{card.index + 1}.</span>
        {card.key === "not_started" ? <span className="min-w-0 break-words text-sm">{card.title}</span>
          : <Link href={withReturnTo(`/parent/studio/presentations/${card.id}`, back)} className="inline-flex min-h-11 min-w-0 items-center break-words text-sm font-bold text-p-primary">{card.title}</Link>}
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${moduleStateTone[card.key]}`}>{moduleStateLabels[card.key]}</span>
        {card.youtube && <span className="text-xs text-p-muted">на YouTube</span>}
      </div>
      {card.key !== "not_started" && card.key !== "working" && <details className="mt-1 text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-bold">✏️ Переробити модуль</summary>
        <form action={remakeCourseModuleAction.bind(null, projectId, card.id)} className="mt-2 space-y-2">
          <label className="block font-bold">Що саме переробити?
            <textarea name="remarks" required minLength={5} maxLength={3000} rows={3} className={`${parentInput} mt-1 w-full py-2 font-normal`} placeholder="Наприклад: на слайді 4 помилка в назві кнопки; слайд 9 пояснити простіше; додати приклад із листом до банку." />
          </label>
          <p className="text-xs text-p-muted">Команда ШІ напише модуль заново з твоїми зауваженнями: сценарій, ілюстрації, озвучка й рецензія. Приблизно до ${COURSE_LESSON_ESTIMATE_USD} з бюджету. {card.key === "ready" || card.key === "published" ? "Поточна готова версія збережеться: якщо зупиниш переробку, вона повернеться." : ""}</p>
          <button className={parentButton}>Переробити модуль {card.index + 1}</button>
        </form>
      </details>}
      {card.key === "working" && <><p className="text-xs text-p-muted">Готується. Зупинити можна на сторінці модуля або кнопкою «Зупинити модулі курсу» нижче.</p><ModuleRemark action={remarkCourseModuleAction.bind(null, projectId, card.id)} /></>}
    </li>)}</ol>
  </section>;
}
