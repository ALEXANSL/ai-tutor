import Link from "next/link";
import type { CourseAudience } from "@/lib/course-studio";

/** D-200: the two flows of the «Майстерня курсів» (children / adults), each with its own main action. */
export const COURSE_FLOWS = {
  child: {
    tab: "Для дітей", icon: "🧒", param: "kids", create: "/parent/studio/new?course=1", button: "✨ Створити курс для дітей",
    intro: "Курс для дитини: назви тему й кількість уроків. Майстерня сама складе план, підготує уроки по черзі, перевірить їх і зробить презентації з озвучкою. Після твого перегляду курс з’явиться в дитини.",
  },
  adult: {
    tab: "Для дорослих", icon: "🧑‍💼", param: "adults", create: "/parent/studio/new?course=adult", button: "✨ Створити курс для дорослих",
    intro: "Курс для дорослих: ШІ, бізнес-аналіз, продажі, твої книги. Українською, англійською або обома мовами: англійська версія — окремий курс, створений англійською, а не переклад звуку. Дитина ці курси не бачить.",
  },
} as const;

/** Big tab cards, like the subject cards on the child's page. */
export function CourseAudienceTabs({ audience }: { audience: CourseAudience }) {
  return <nav aria-label="Для кого курси" className="mb-6 grid max-w-2xl grid-cols-2 gap-3">
    {(["child", "adult"] as const).map(key => {
      const item = COURSE_FLOWS[key], active = key === audience;
      return <Link key={key} href={`/parent/course-studio?for=${item.param}`} aria-current={active ? "page" : undefined}
        className={`flex min-h-20 items-center gap-3 rounded-2xl border-2 p-4 text-lg font-bold transition-colors ${active ? "border-p-primary bg-p-primary text-white" : "border-p-line bg-p-surface text-p-text hover:border-p-primary"}`}>
        <span aria-hidden="true" className="text-3xl">{item.icon}</span>{item.tab}
      </Link>;
    })}
  </nav>;
}
