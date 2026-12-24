import Link from "next/link";
import { Lessons } from "@/components/parent/jarvis/Lessons";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { WITHDRAWN } from "@/server/jarvis/handoff";
import { judgedResults, listLessons } from "@/server/jarvis/lessons";
import { PageTitle } from "../../ui";

export const dynamic = "force-dynamic";

/** JARVIS M4: rules that grew out of the parent's remarks, and how the agents' results are doing. No AI calls. */
export default async function LessonsPage() {
  const { familyId } = await requireParentAccess();
  const [lessons, judged, timeZone] = await Promise.all([
    listLessons(familyId).catch(() => null), judgedResults(familyId, WITHDRAWN).catch(() => null), getFamilyTimezone(forFamily(familyId)),
  ]);
  return <>
    <PageTitle action={<Link href="/parent#jarvis" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← До огляду</Link>}>Уроки агентів</PageTitle>
    <p className="mb-4 max-w-2xl text-sm text-p-muted">Правила, які Джарвіс додає до кожного нового завдання для Claude Code чи Codex. Діє лише те, що дозволив ти. Самі моделі від цього не перенавчаються.</p>
    <Lessons lessons={lessons} judged={judged} timeZone={timeZone} />
  </>;
}
