import { LanguageTrainer } from "@/components/trainer/LanguageTrainer";
import { schoolToday } from "@/lib/eschool";
import { ukrStatuses } from "@/lib/ukr-handbook";
import { requireChild } from "@/server/auth/guards";
import { loadStatuses } from "@/server/handbook/load";
import { findSchoolSubject } from "@/server/subjects/by-icon";
import { readTrainer, UKRAINIAN } from "@/server/trainer/store";

export const metadata = { title: "Тренажер правопису" };

/** D-259: the Ukrainian spelling game. `?rule=` comes from a handbook card. */
export default async function UkrainianTrainerPage({ searchParams }: { searchParams: Promise<{ rule?: string | string[] }> }) {
  const { ctx, profile } = await requireChild();
  const { rule } = await searchParams;
  const [progress, subject] = await Promise.all([readTrainer(UKRAINIAN, ctx.familyId, profile.id).catch(() => null), findSchoolSubject(ctx.familyId, "ukrLang").catch(() => null)]);
  const statuses = await loadStatuses(ctx.familyId, profile.id, subject, ukrStatuses);
  return <LanguageTrainer childId={profile.id} today={schoolToday()} initial={progress} statuses={statuses} startWith={typeof rule === "string" ? rule : null} back={subject ? { href: `/subject/${subject.id}`, label: "← До української мови" } : { href: "/today", label: "← На головну" }} />;
}
