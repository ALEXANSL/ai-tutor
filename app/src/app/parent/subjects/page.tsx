import { SectionTabs } from "@/components/parent/SectionTabs";
import Link from "next/link";
import { toggleSubjectActiveAction } from "@/app/actions/subjects";
import { ActiveToggle } from "@/components/parent/subjects/ActiveToggle";
import { AddSubjectForm } from "@/components/parent/subjects/AddSubjectForm";
import { uk } from "@/i18n/uk";
import { requireParentAccess } from "@/server/auth/guards";
import { listSubjectsOverview } from "@/server/subjects/queries";
import { SubjectIcon } from "@/components/brand/SubjectIcon";
import { subjectBrand } from "@/lib/subject-brand";
import { PageTitle } from "../ui";

/**
 * "Предмети" (US-3.1, US-3.2, and — since E-22/ADR-030 — US-22.1): activate a
 * subject, pick its current topic, see the forecast-plan; add a new school
 * subject or toggle one's visibility to the child (VP-52: grey tile, not
 * hidden — unchanged for this kind).
 */
export default async function SubjectsPage() {
  const { familyId } = await requireParentAccess();
  const subjects = await listSubjectsOverview(familyId, "school_subject");
  const t = uk.parent.subjects;

  return (
    <>
      <SectionTabs section="subjects" />
      <PageTitle>{t.title}</PageTitle>
      <p className="-mt-2 mb-4 text-[15px] text-p-muted">Натисни на предмет, щоб побачити його уроки. Нові уроки готує Майстерня ШІ.</p>
      {/* Deeper review 2026-12-06: the whole card opens the subject; the rare "add subject" form goes last. */}
      <ul className="mb-5 grid gap-3 min-[720px]:grid-cols-2">
        {subjects.map((s) => {
          const brand = subjectBrand(s.name);
          return (
            <li key={s.id} className={`flex items-center gap-3 rounded-2xl border border-p-line bg-p-surface p-3.5 ${s.active ? "" : "opacity-70"}`}>
              <Link href={`/parent/subjects/${s.id}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3">
                <SubjectIcon icon={brand.icon} color={brand.color} className="h-12 w-12 flex-none" />
                <span className="min-w-0">
                  <span className="block text-[17px] font-bold leading-snug">{s.name}</span>
                  <span className="block text-[13px] text-p-muted">{s.active ? t.status.active : t.status.inactive}</span>
                </span>
                <span aria-hidden="true" className="ml-auto text-xl text-p-muted">›</span>
              </Link>
              <ActiveToggle action={toggleSubjectActiveAction} idFieldName="subjectId" id={s.id} active={s.active} labels={t.toggleActive} />
            </li>
          );
        })}
      </ul>
      <AddSubjectForm />
    </>
  );
}
