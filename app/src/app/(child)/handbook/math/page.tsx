import { Suspense } from "react";
import { MathHandbook } from "@/components/handbook/MathHandbook";
import { handbookMatches, handbookStatuses } from "@/lib/math-handbook";
import { requireChild } from "@/server/auth/guards";
import { loadCardLessons, loadStatuses } from "@/server/handbook/load";
import { findSchoolSubject } from "@/server/subjects/by-icon";

export const metadata = { title: "Довідник з математики" };

/** D-258: short cards, marked by what the class has already studied and linked to our lessons. */
export default async function MathHandbookPage() {
  const { ctx, profile } = await requireChild();
  const subject = await findSchoolSubject(ctx.familyId, "math").catch(() => null);
  const [statuses, lessons] = await Promise.all([loadStatuses(ctx.familyId, profile.id, subject, handbookStatuses), loadCardLessons(ctx.familyId, subject, handbookMatches)]);
  return (
    <Suspense>
      <MathHandbook statuses={statuses} lessons={lessons} back={subject ? { href: `/subject/${subject.id}`, label: "← До математики" } : { href: "/today", label: "← На головну" }} />
    </Suspense>
  );
}
