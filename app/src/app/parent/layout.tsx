import { listSubjects } from "@/server/books/queries";
import { AssistantControls } from "@/components/parent/jarvis/AssistantControls";
import { MiaWebProvider } from "@/components/parent/jarvis/MiaWebAvailability";
import { NameProvider } from "@/components/parent/jarvis/Name";
import { readName } from "@/server/jarvis/name";
import { exitParentModeAction } from "@/app/actions/parent-mode";
import { IdleWatcher } from "@/components/parent/IdleWatcher";
import { parentModeAutoExit } from "@/server/auth/parent-mode-policy";
import { Sidebar } from "@/components/parent/Sidebar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { parentNav, sortedNav } from "@/core/registries/navigation";
import { uk } from "@/i18n/uk";
import { registerAll } from "@/modules";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";
import { loadParentSettings } from "@/server/persona/service";
import { NEEDS_DECISION_FILTER } from "@/lib/notification-priority";

registerAll();

/**
 * Parent cabinet shell (mockup 10, NFR-A11Y-5). Access: the parent's own
 * account, or the child's tablet in PIN-unlocked parent mode (US-1.5), which
 * shows one "Режим тата" mark in the header and auto-exits when idle.
 */
export default async function ParentLayout({ children }: { children: React.ReactNode }) {
  const access = await requireParentAccess();
  const scope = forFamily(access.familyId);
  const [{ count: unread }, settings, assistantName, subjects] = await Promise.all([
    scope.count("notifications").is("read_at", null).or(NEEDS_DECISION_FILTER),
    loadParentSettings(scope),
    readName(access.familyId),
    listSubjects(access.familyId).catch(() => []),
  ]);
  const t = uk.parent.shell;
  const autoExit = parentModeAutoExit();
  const tablet = access.via === "tablet";

  const footer = tablet ? (
    <div className="flex flex-col gap-2">
      <form action={exitParentModeAction}>
        <button type="submit" className="min-h-11 w-full rounded-xl border border-p-line text-sm font-bold">
          {t.exitParentMode}
        </button>
      </form>
      {/* BUG-004: a way to leave the Google account too, not only parent mode — so the
          parent does not need a private/incognito window on a shared tablet. */}
      <form action="/auth/signout" method="post">
        <button type="submit" className="min-h-11 w-full rounded-xl border border-p-line text-sm font-bold text-p-danger">
          {t.signOut}
        </button>
      </form>
      <p className="text-center text-[11px] text-p-muted">{autoExit ? t.autoExitHint(settings.parent_mode_idle_min) : t.manualExitHint}</p>
    </div>
  ) : (
    <form action="/auth/signout" method="post">
      <button type="submit" className="min-h-11 w-full rounded-xl border border-p-line text-sm font-bold">
        {t.signOut}
      </button>
    </form>
  );

  const badge = tablet && (
    <span role="status" className="rounded-full bg-p-primary px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white">
      {t.tabletBadge}
    </span>
  );

  return (
    <div className="min-h-screen bg-p-bg font-parent text-p-text min-[820px]:grid min-[820px]:grid-cols-[240px_1fr]">
      {tablet && autoExit && <IdleWatcher idleMinutes={settings.parent_mode_idle_min} />}
      <Sidebar items={sortedNav(parentNav.list())} unread={unread ?? 0} footer={footer} headerEnd={badge} />
      <div className="px-4 pt-4 pb-16 min-[820px]:px-6.5 min-[820px]:pt-6">
        {/* Audit finding 7: the parent-mode mark appears once, next to the theme switch. */}
        <MiaWebProvider enabled={process.env.MIA_PUBLIC_WEB === "enabled"}>
          <NameProvider name={assistantName}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <AssistantControls subjects={subjects.map(({ id, name }) => ({ id, name }))} />
              <span className="hidden min-[820px]:inline">{badge}</span>
              <ThemeToggle variant="parent" />
            </div>
            {children}
          </NameProvider>
        </MiaWebProvider>
      </div>
    </div>
  );
}

