import Link from "next/link";
import { PageTitle } from "@/app/parent/ui";
import { withReturnTo } from "@/lib/return-to";

export type StudioTab = "overview" | "week" | "ahead" | "catalog" | "presentations" | "imports";

/** D-189: the tabs of the Майстерня ШІ, the same on every one of its screens. «Школа на завтра»
 * is gone: the week plan shows every day of the schedule, so the two screens duplicated each other. */
export const STUDIO_TABS: { key: StudioTab; href: string; label: string }[] = [
  { key: "overview", href: "/parent/studio", label: "Огляд" },
  { key: "week", href: "/parent/studio?tab=week", label: "Розклад тижня" },
  // D-194: the next textbook topics of one subject, prepared ahead of school.
  { key: "ahead", href: "/parent/studio?tab=ahead", label: "Наперед за підручником" },
  { key: "catalog", href: "/parent/studio?tab=catalog", label: "Усі уроки" },
  { key: "presentations", href: "/parent/studio/presentations", label: "Відео й презентації" },
  { key: "imports", href: "/parent/studio?tab=course", label: "Свої файли" },
];

const tabClass = (active: boolean) => `inline-flex min-h-11 shrink-0 items-center rounded-xl border px-3 text-sm font-bold ${active ? "border-p-primary bg-[color-mix(in_srgb,var(--p-primary)_12%,transparent)] text-p-primary" : "border-p-line"}`;

/** Title, the one main action and the tabs. `from` is this screen, so «Назад» after a launch comes back here. */
export function StudioNav({ active, from }: { active: StudioTab; from: string }) {
  return <>
    <PageTitle action={<Link href="/parent/course-studio" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Цілий курс — у Майстерні курсів →</Link>}>Майстерня ШІ</PageTitle>
    <div className="-mt-2 mb-4"><Link href={withReturnTo("/parent/studio/new", from)} className="inline-flex min-h-12 items-center rounded-xl bg-p-primary px-5 text-[15px] font-bold text-white">✨ Створити новий урок</Link></div>
    <nav aria-label="Розділи Майстерні" className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1">
      {STUDIO_TABS.map(tab => <Link key={tab.key} href={tab.href} aria-current={tab.key === active ? "page" : undefined} className={tabClass(tab.key === active)}>{tab.label}</Link>)}
    </nav>
  </>;
}
