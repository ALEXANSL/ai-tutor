import { TimesTrainer } from "@/components/trainer/TimesTrainer";
import { schoolToday } from "@/lib/eschool";
import { requireChild } from "@/server/auth/guards";
import { findMathSubject } from "@/server/subjects/math";
import { readTrainer } from "@/server/trainer/store";

export const metadata = { title: "Таблиця множення" };

/** D-258: the multiplication-table game. */
export default async function MultiplicationTrainerPage() {
  const { ctx, profile } = await requireChild();
  const [progress, subject] = await Promise.all([readTrainer(ctx.familyId, profile.id).catch(() => null), findMathSubject(ctx.familyId).catch(() => null)]);
  return <TimesTrainer childId={profile.id} today={schoolToday()} initial={progress} back={subject ? { href: `/subject/${subject.id}`, label: "← До математики" } : { href: "/today", label: "← На головну" }} />;
}
