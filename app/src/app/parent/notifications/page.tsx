import Link from "next/link";
import { markAllNotificationsReadAction } from "@/app/actions/parent";
import { uk } from "@/i18n/uk";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import type { NotificationRow } from "@/server/db/types";
import { NEEDS_DECISION_FILTER } from "@/lib/notification-priority";
import { PageTitle } from "../ui";

const ICONS: Record<string, string> = {
  nickname_changed: "✏️",
  persona_changed: "🧑‍🏫",
  tutor_name_rejected: "🛑",
  pin_lockout: "🔑",
  budget_state: "💳",
  provider_fallback: "🔁",
  lesson_block_needs_review: "🧐",
  lesson_started_with_fallback: "🧩",
  safety_alert: "⚠️",
  external_delivery_failed: "📵",
  telegram_linked: "🔗",
  break_missed: "☕",
};
const WITH_CHANGE_BUTTON = new Set(["nickname_changed", "persona_changed", "tutor_name_rejected"]);
/** Where the parent acts on an event that needs a decision (audit finding 6). */
const ACTION_LINK: Record<string, { href: string; label: string }> = {
  safety_alert: { href: "/parent/conversations", label: "Переглянути розмову" },
  pin_lockout: { href: "/parent/settings", label: "Відкрити налаштування PIN" },
  budget_state: { href: "/parent/budget", label: "Відкрити бюджет" },
};

function title(n: NotificationRow): string {
  const types = uk.parent.notifications.types;
  const p = n.payload as Record<string, never>;
  switch (n.type) {
    case "nickname_changed":
      return types.nickname_changed(p);
    case "persona_changed":
      return types.persona_changed(p);
    case "tutor_name_rejected":
      return types.tutor_name_rejected(p);
    case "pin_lockout":
      return types.pin_lockout(p);
    case "budget_state":
      return types.budget_state(p);
    case "provider_fallback":
      return types.provider_fallback(p);
    case "lesson_block_needs_review":
      return types.lesson_block_needs_review(p);
    case "lesson_started_with_fallback":
      return types.lesson_started_with_fallback(p);
    case "safety_alert":
      return types.safety_alert(p);
    case "external_delivery_failed":
      return types.external_delivery_failed(p);
    case "telegram_linked":
      return types.telegram_linked();
    case "break_missed":
      return types.break_missed();
    default:
      return types.unknown;
  }
}


/** Notification centre (US-11.6): urgent first, unread marked; S0 events have a "Змінити" link. */
export default async function NotificationsPage() {
  const { familyId } = await requireParentAccess();
  const scope = forFamily(familyId);
  const timeFormat = new Intl.DateTimeFormat("uk-UA", {
    timeZone: await getFamilyTimezone(scope),
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  const columns = "id, type, severity, payload, read_at, created_at";
  // Two reads, so a flood of routine events never pushes a decision off the page.
  const [{ data }, { data: pending }] = await Promise.all([
    scope.select("notifications", columns).order("created_at", { ascending: false }).limit(100).returns<NotificationRow[]>(),
    scope
      .select("notifications", columns)
      .is("read_at", null)
      .or(NEEDS_DECISION_FILTER)
      .order("created_at", { ascending: false })
      .limit(50)
      .returns<NotificationRow[]>(),
  ]);
  const t = uk.parent.notifications;
  // Audit finding 6: what needs the parent comes first; everything else is history.
  const decide = [...(pending ?? [])].sort((a, b) => Number(b.severity === "urgent") - Number(a.severity === "urgent"));
  const decideIds = new Set(decide.map((n) => n.id));
  const list = [...decide, ...(data ?? []).filter((n) => !decideIds.has(n.id))];
  const rest = list.filter((n) => !decideIds.has(n.id));
  const item = (n: NotificationRow) => (
    <li
      key={n.id}
      className={`flex gap-3.5 rounded-2xl border bg-p-surface px-4.5 py-4 ${n.severity === "urgent" ? "border-2 border-p-danger" : "border-p-line"}`}
    >
      <span className="text-xl" aria-hidden="true">
        {ICONS[n.type] ?? "🔔"}
      </span>
      <div className="flex-1">
        {n.severity === "urgent" && (
          <span className="mr-2 rounded-full bg-p-bg px-2 py-0.5 text-[12px] font-bold text-p-danger">{t.tags.urgent}</span>
        )}
        <b className="text-[15px]">{title(n)}</b>
        {WITH_CHANGE_BUTTON.has(n.type) && (
          <p className="mt-1 text-[14px]">
            {n.type === "nickname_changed" && <span className="text-p-muted">{t.nicknameHint} </span>}
            <Link href="/parent/child" className="font-bold text-p-primary">
              {t.change}
            </Link>
          </p>
        )}
        {ACTION_LINK[n.type] && (
          <p className="mt-1 text-[14px]">
            <Link href={ACTION_LINK[n.type]!.href} className="font-bold text-p-primary">
              {ACTION_LINK[n.type]!.label} ▸
            </Link>
          </p>
        )}
      </div>
      <div className="flex flex-col items-end gap-1 text-xs text-p-muted">
        {!n.read_at && <span className="h-2.5 w-2.5 rounded-full bg-p-primary" aria-label={t.unreadDot} />}
        <time dateTime={n.created_at}>{timeFormat.format(new Date(n.created_at))}</time>
      </div>
    </li>
  );

  return (
    <>
      <PageTitle
        action={
          list.some((n) => !n.read_at) && (
            <form action={markAllNotificationsReadAction}>
              <button type="submit" className="min-h-11 rounded-xl border border-p-line px-3.5 text-[13px] font-bold">
                {t.markAllRead}
              </button>
            </form>
          )
        }
      >
        {t.title}
      </PageTitle>
      {list.length === 0 && <p className="text-p-muted">{t.empty}</p>}
      {list.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2.5 text-[16px] font-bold">{t.decideTitle}</h2>
          {decide.length ? (
            <ul className="flex flex-col gap-2.5">{decide.map(item)}</ul>
          ) : (
            <p className="rounded-2xl border border-p-line bg-p-surface px-4.5 py-4 text-[14px] text-p-muted">{t.decideEmpty}</p>
          )}
        </section>
      )}
      {rest.length > 0 && (
        <details className="rounded-2xl border border-p-line bg-p-surface">
          <summary className="flex min-h-12 cursor-pointer items-center px-4.5 text-[15px] font-bold">{t.restTitle(rest.length)}</summary>
          <p className="px-4.5 pb-3 text-[13px] text-p-muted">{t.restHint}</p>
          <ul className="flex flex-col gap-2.5 px-3 pb-3">{rest.map(item)}</ul>
        </details>
      )}
    </>
  );
}
