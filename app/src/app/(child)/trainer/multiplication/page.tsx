import { TimesTrainer } from "@/components/trainer/TimesTrainer";
import { schoolToday } from "@/lib/eschool";
import { requireChild } from "@/server/auth/guards";
import { findSchoolSubject } from "@/server/subjects/by-icon";
import { readTrainer, TIMES } from "@/server/trainer/store";

export const metadata = { title: "Таблиця множення" };

/** D-258: the multiplication-table game. */
export default async function MultiplicationTrainerPage() {
  const { ctx, profile } = await requireChild();
  const [progress, subject] = await Promise.all([readTrainer(TIMES, ctx.familyId, profile.id).catch(() => null), findSchoolSubject(ctx.familyId, "math").catch(() => null)]);
  return <TimesTrainer childId={profile.id} today={schoolToday()} initial={progress} back={subject ? { href: `/subject/${subject.id}`, label: "← До математики" } : { href: "/today", label: "← На головну" }} />;
}
