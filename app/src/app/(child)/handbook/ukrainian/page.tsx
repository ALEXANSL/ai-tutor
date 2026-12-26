import { Suspense } from "react";
import { UkrHandbook } from "@/components/handbook/UkrHandbook";
import { ukrMatches, ukrStatuses } from "@/lib/ukr-handbook";
import { requireChild } from "@/server/auth/guards";
import { loadCardLessons, loadStatuses } from "@/server/handbook/load";
import { findSchoolSubject } from "@/server/subjects/by-icon";

export const metadata = { title: "Довідник з української мови" };

/** D-259: short cards, marked by what the class has already studied and linked to our lessons. */
export default async function UkrHandbookPage() {
  const { ctx, profile } = await requireChild();
  const subject = await findSchoolSubject(ctx.familyId, "ukrLang").catch(() => null);
  const [statuses, lessons] = await Promise.all([loadStatuses(ctx.familyId, profile.id, subject, ukrStatuses), loadCardLessons(ctx.familyId, subject, ukrMatches)]);
  return (
    <Suspense>
      <UkrHandbook statuses={statuses} lessons={lessons} back={subject ? { href: `/subject/${subject.id}`, label: "← До української мови" } : { href: "/today", label: "← На головну" }} />
    </Suspense>
  );
}
