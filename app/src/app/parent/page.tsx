import Link from "next/link";
import { after } from "next/server";
import { tidyChildContentSoon } from "@/server/content/tidy";
import { uk } from "@/i18n/uk";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";
import type { ChildProfileRow } from "@/server/db/types";
import { FolderAccessBanner } from "@/components/parent/books/FolderAccessBanner";
import { getFolderAccessStatus } from "@/server/drive/service";
import { loadParentSettings } from "@/server/persona/service";
import { listSchoolEntries } from "@/server/eschool/store";
import { getBudget } from "@/server/ai/store";
import { overviewRooms } from "@/server/jarvis/rooms";
import { givenRights } from "@/server/jarvis/rights";
import { waitingForParent } from "@/server/jarvis/waiting";
import { grantState } from "@/lib/grant";
import { priorities } from "@/lib/jarvis";
import { JarvisOverview } from "./jarvis/overview";
import { voiceActor } from "@/server/voice/service";
import { homeworkSummary } from "@/lib/homework-summary";
import { studioCatalog } from "@/server/studio/catalog";
import { studioActive, studioStateLabels } from "@/lib/studio";
import { NEEDS_DECISION_FILTER } from "@/lib/notification-priority";
import { parentNav, sortedNav, type NavItem } from "@/core/registries/navigation";
import { registerAll } from "@/modules";
import { SectionCards, type SectionCard } from "@/components/parent/SectionCards";
import { PageTitle, Panel } from "./ui";

registerAll();

/** Overview (D-131/D-132): real homework, AI Studio queue, spend and notifications — no fixed placeholder texts. */
export default async function ParentDashboard() {
  const { familyId } = await requireParentAccess();
  // D-182: lessons placed in a course of their own before the fix move to their subject (in the background).
  after(() => tidyChildContentSoon(familyId));
  const scope = forFamily(familyId);
  const [{ count: unread }, { data: child }, settings, access, homework, budget, rooms, studio, waiting, rights] = await Promise.all([
    scope.count("notifications").is("read_at", null).or(NEEDS_DECISION_FILTER),
    scope.select("child_profile", "nickname, tutor_name").limit(1).maybeSingle<Pick<ChildProfileRow, "nickname" | "tutor_name">>(),
    loadParentSettings(scope),
    getFolderAccessStatus(familyId),
    voiceActor(familyId).then(({ child }) => listSchoolEntries(familyId, child.id)).then(r => homeworkSummary(r.entries)).catch(() => null),
    getBudget(familyId).catch(() => null),
    overviewRooms(familyId).then(priorities).catch(() => null),
    studioCatalog(familyId, { q: "", subject: "", page: 0 }).catch(() => null),
    waitingForParent(familyId).catch(() => null),
    givenRights(familyId).then(list => list.map(({ grant, ...r }) => ({ ...r, state: grantState(grant, new Date()), used: grant.used.length, max: grant.max }))).catch(() => null),
  ]);
  // Read-only: the overview never wakes or resumes Studio work.
  const requiresReview = (state: Parameters<typeof studioActive>[0]) => state === "ready" || state === "needs_changes";
  const studioItems = (studio?.items ?? []).flatMap(({ versions }) =>
    versions.find(item => requiresReview(item.state)) ?? versions.find(item => studioActive(item.state)) ?? []);
  const working = studioItems.filter(item => studioActive(item.state));
  const review = studioItems.filter(item => requiresReview(item.state));
  const t = uk.parent.dashboard;

  // Section cards: every menu section except the overview itself, plus notifications first.
  const nav = sortedNav(parentNav.list()).filter((item): item is NavItem & { href: string } => !!item.href && item.key !== "dashboard");
  const liveLine: Record<string, string | undefined> = {
    studio: studio ? `Готуються: ${working.length} · Чекають перегляду: ${review.length}` : undefined,
    school: homework ? `ДЗ на сьогодні: ${homework.today} · Незабаром: ${homework.soon}${homework.overdue > 0 ? ` · Прострочені: ${homework.overdue}` : ""}` : "Щоденник ще не підключено",
  };
  const sections: SectionCard[] = [
    { key: "notifications", href: "/parent/notifications", label: uk.parent.nav.notifications, icon: "🔔", color: "#FF5C8A", line: (unread ?? 0) > 0 ? t.unread : "Нічого не чекає на твоє рішення", count: unread ?? 0, countLabel: t.unread },
    ...nav.map(item => ({
      key: item.key,
      href: item.href,
      label: item.label,
      icon: item.icon,
      color: item.color ?? "#6B7280",
      line: liveLine[item.key] ?? item.hint ?? "",
      count: item.key === "studio" ? review.length : 0,
      countLabel: "Чекають перегляду",
    })),
  ];

  return (
    <>
      <PageTitle
        action={
          // Deeper review 2026-12-06: creating a lesson is the one main action of the cabinet.
          <Link href="/parent/studio/new" className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-p-primary px-5 text-[15px] font-bold text-white">
            ✨ Створити новий урок
          </Link>
        }
      >
        JARVIS · {t.title}
      </PageTitle>
      {/* US-2.1 KP-2: the warning is shown in the cabinet, not only in "Мої книги". */}
      <FolderAccessBanner status={access} />
      <JarvisOverview waiting={waiting} rights={rights} rooms={rooms} budget={budget} />

      {/* Alex 2026-12-15 (D-199): the cabinet home is a set of section cards, like the subject
          tiles on the child's home — each with its colour, icon and the one thing that matters now. */}
      <SectionCards cards={sections} />

      {homework && homework.open.length > 0 && (
        <Panel title="Найближчі домашні завдання">
          <ul className="space-y-2">
            {homework.open.map((item) => (
              <li key={item.id} className="rounded-xl border border-p-line p-3 text-[13px]">
                <b>{item.subject}</b> · <span className="text-p-muted">{item.due}</span>
                {item.text && <p className="mt-1 line-clamp-2 text-p-muted">{item.text}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid gap-4 min-[980px]:grid-cols-[1.4fr_1fr]">
        <Panel title="Майстерня ШІ">
          {studio ? (
            working.length + review.length === 0 && <p className="mb-3 text-sm text-p-muted">Зараз нічого не готується і нічого не чекає на перегляд.</p>
          ) : (
            <p className="mb-3 text-sm text-p-muted">Не вдалося завантажити стан Майстерні.</p>
          )}
          {[...review, ...working].slice(0, 4).map(item => (
            <Link key={item.id} href={`/parent/studio/${item.id}?from=%2Fparent`} className="mb-2 block rounded-xl border border-p-line p-3 text-[13px]">
              <b>{item.title}</b> · <span className="text-p-muted">{studioStateLabels[item.state]}</span>
            </Link>
          ))}
          <Link href="/parent/studio" className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Огляд Майстерні: прогрес і готові уроки ▸</Link>
        </Panel>
        <Panel title={t.stateTitle}>
          <dl className="text-[13px]">
            {[
              [t.childNickname, child?.nickname ?? t.notChosenYet],
              [t.tutorName, child?.tutor_name ?? t.notChosenYet],
              [t.pinState, settings.pin_hash ? t.pinSet : t.pinNotSet],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-p-line py-2.5 last:border-b-0">
                <dt className="text-p-muted">{k}</dt>
                <dd className="text-right font-bold">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </>
  );
}
