import { SettingsFocus } from "./SettingsFocus";
import { NameForm } from "@/components/parent/jarvis/NameForm";
import { SectionTabs } from "@/components/parent/SectionTabs";
import { listLiteratureCandidateMaterials } from "@/app/actions/literature-extraction";
import { ContentQaSweepPanel } from "@/components/parent/ContentQaSweepPanel";
import { LiteratureExtractionPanel } from "@/components/parent/LiteratureExtractionPanel";
import { LiteratureImportPanel } from "@/components/parent/LiteratureImportPanel";
import { GoogleDriveConnectPanel, type DriveConnectQueryStatus } from "@/components/parent/GoogleDriveConnectPanel";
import { PinForm } from "@/components/parent/PinForm";
import { UrgentChannelsPanel } from "@/components/parent/UrgentChannelsPanel";
import { uk } from "@/i18n/uk";
import { parentSetAllowSkipTestsAction } from "@/app/actions/parent";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { getDriveConnectionStatus } from "@/server/drive/oauth";
import { DRIVE_OAUTH_NOT_CONFIGURED_MESSAGE, DRIVE_UPLOADS_FOLDER_PASTE_HINT } from "@/lib/drive-connect-messages";
import { isEmailConfigured } from "@/server/notify/email";
import { loadParentSettings } from "@/server/persona/service";
import { PageTitle, Panel, parentButton } from "../ui";
import { saveQualitySettingsAction } from "@/app/actions/quality";
import { baseOwnerRules, qualitySettings } from "@/server/quality/rules";
import { OWNER_RULES_MAX } from "@/lib/quality";
import { MonthlyLimitForm } from "@/components/parent/MonthlyLimitForm";
import { loadMonthlyLimit } from "@/server/budget/limit";

type Search = Promise<{ drive?: string; drive_error?: string; }>;
const KNOWN_ERRORS: DriveConnectQueryStatus[] = ["denied", "state", "not_configured", "failed"];

// The content_qa sweep can process the whole library and take a while
// (§ContentQaSweepPanel) — same generous budget as the books indexing
// routes and the lesson-generation pages (`(child)/subject/[id]`, etc.).
export const maxDuration = 300;

/** Settings (S0 part): the parent-mode PIN (US-1.5 KP-5) and its policy. */
export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const { familyId, via } = await requireParentAccess();
  const scope = forFamily(familyId);
  const [settings, timeZone, drive, query, literatureMaterials, quality, limit] = await Promise.all([
    loadParentSettings(scope),
    getFamilyTimezone(scope),
    getDriveConnectionStatus(familyId),
    searchParams,
    listLiteratureCandidateMaterials(familyId),
    qualitySettings(familyId),
    loadMonthlyLimit(familyId),
  ]);
  const t = uk.parent.settings;
  const queryStatus: DriveConnectQueryStatus =
    query.drive === "connected"
      ? "connected"
      : (KNOWN_ERRORS.find((e) => e === query.drive_error) ?? null);
  const lockedUntil =
    settings.pin_locked_until && new Date(settings.pin_locked_until) > new Date()
      ? new Intl.DateTimeFormat("uk-UA", { timeZone, hour: "2-digit", minute: "2-digit" }).format(
          new Date(settings.pin_locked_until),
        )
      : null;
  const driveConnectedAt = drive.connectedAt
    ? new Intl.DateTimeFormat("uk-UA", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(
        new Date(drive.connectedAt),
      )
    : null;

  return (
    <>
      <SettingsFocus />
      <SectionTabs section="family" />
      <PageTitle>{t.title}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2">
        <details name="settings-group" className="rounded-3xl border-b-4 bg-p-surface open:col-span-full" style={{ borderColor: "var(--primary)" }}>
          <summary className="cursor-pointer rounded-3xl px-5 py-4 font-bold" style={{ background: "color-mix(in srgb, var(--primary) 13%, var(--p-surface))" }}>
            Асистент і бюджет<span className="mt-1 block text-sm font-normal text-p-muted">Ім’я, ліміт на ШІ та правила якості</span>
          </summary>
          <div className="p-3">
      <Panel title="Мій асистент">
        <NameForm />
      </Panel>
      <Panel title="Місячний ліміт на ШІ">
        {/* D-221: the limit lives first in «Налаштування» (Alex couldn't find it under «Бюджет і моделі»). */}
        <p className="text-[14px]">Цього місяця витрачено <b>${limit.spentUsd.toFixed(2)}</b> з <b>${limit.limitUsd.toFixed(2)}</b>.</p>
        {limit.state === "budget" || limit.state === "hard_stop" ? <p className="mt-1 text-[13px] font-bold text-p-danger">Ліміт вичерпано: нові уроки й курси чекають, доки ти його не збільшиш.</p> : null}
        <MonthlyLimitForm current={limit.limitUsd} />
        <p className="mt-2 text-[12px] text-p-muted">Докладні витрати за функціями й уроками — у <a href="/parent/budget" className="font-bold text-p-primary underline">Бюджеті і моделях</a>.</p>
      </Panel>
      <Panel title="Правила для ШІ й контроль якості">
        {/* D-175: one store of Alex's rules that every agent reads, and the quality switches. */}
        <p className="mb-3 text-[13px] text-p-muted">Ці правила читає кожен агент: презентації, курси, сценарії й тексти YouTube. Перед роботою агент сам досліджує тему в інтернеті, а після — незалежний рецензент перевіряє результат і відправляє на виправлення. Тобі показується лише короткий звіт і те, що агенти не змогли виправити самі.</p>
        <form action={saveQualitySettingsAction} className="space-y-3">
          <label className="flex min-h-11 items-center gap-2.5 text-[14px]">
            <input type="checkbox" name="research" defaultChecked={quality.research} className="h-5 w-5 accent-[var(--p-primary)]" />
            Досліджувати тему в інтернеті перед роботою (методики, перевірка фактів, джерела) — ≈ $0.3 за урок
          </label>
          <label className="flex min-h-11 items-center gap-2.5 text-[14px]">
            <input type="checkbox" name="recheck" defaultChecked={quality.recheck} className="h-5 w-5 accent-[var(--p-primary)]" />
            Друга перевірка після виправлень — до ≈ $0.5 за урок, лише коли перша знайшла помилки
          </label>
          <label className="block text-[14px] font-bold">
            Мої додаткові правила (мають перевагу над загальними)
            <textarea name="rules" defaultValue={quality.rules} maxLength={OWNER_RULES_MAX} rows={5} placeholder="Наприклад: у курсах для дорослих — приклади з продажів і бізнес-аналізу; у серіях про динозаврів — лише сучасні наукові реконструкції." className="mt-1 block w-full rounded-xl border border-p-line p-3 font-normal" />
          </label>
          <button type="submit" className={parentButton}>Зберегти правила</button>
        </form>
        <details className="mt-3 text-[13px]">
          <summary className="cursor-pointer font-bold">Загальні правила, які вже знають агенти</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-p-muted">{baseOwnerRules(["lesson", "course", "scenario", "youtube"])}</pre>
        </details>
      </Panel>
          </div>
        </details>
        <details name="settings-group" className="rounded-3xl border-b-4 bg-p-surface open:col-span-full" style={{ borderColor: "var(--sky)" }}>
          <summary className="cursor-pointer rounded-3xl px-5 py-4 font-bold" style={{ background: "color-mix(in srgb, var(--sky) 13%, var(--p-surface))" }}>
            Родина й безпека<span className="mt-1 block text-sm font-normal text-p-muted">PIN, тести та сповіщення</span>
          </summary>
          <div className="p-3">
      <Panel title={t.pinTitle}>
        <p className="mb-1 text-sm font-bold">{settings.pin_hash ? t.pinCurrentSet : t.pinCurrentNotSet}</p>
        {lockedUntil && <p className="mb-1 text-sm font-bold text-p-danger">{t.pinLockedUntil(lockedUntil)}</p>}
        <p className="mb-4 text-sm text-p-muted">{t.pinHelp}</p>
        <p className="mb-4 text-xs text-p-muted">
          {t.policy(settings.pin_max_attempts, settings.pin_lock_minutes, settings.parent_mode_idle_min)}
        </p>
        {via === "account" ? <PinForm /> : <p className="text-sm">{t.pinOnlyOwnAccount}</p>}
      </Panel>
      <Panel title={t.testsTitle}>
        <p className="mb-3 text-[13px] text-p-muted">{t.testsHelp}</p>
        <form action={parentSetAllowSkipTestsAction} className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-11 flex-1 items-center gap-2.5 text-[14px]">
            <input
              type="checkbox"
              name="allowSkipTests"
              defaultChecked={settings.allow_skip_tests}
              className="h-5 w-5 accent-[var(--p-primary)]"
            />
            {t.allowSkipTestsLabel}
          </label>
          <button type="submit" className={parentButton}>
            {t.save}
          </button>
        </form>
      </Panel>
      <Panel title={t.urgentTitle}>
        <p className="mb-3 text-[13px] text-p-muted">{t.urgentHelp}</p>
        <UrgentChannelsPanel emailConfigured={isEmailConfigured()} telegramLinked={settings.telegram_linked_at != null} />
      </Panel>
          </div>
        </details>
        <details name="settings-group" open={queryStatus !== null} className="rounded-3xl border-b-4 bg-p-surface open:col-span-full" style={{ borderColor: "var(--secondary)" }}>
          <summary className="cursor-pointer rounded-3xl px-5 py-4 font-bold" style={{ background: "color-mix(in srgb, var(--secondary) 13%, var(--p-surface))" }}>
            Підключення<span className="mt-1 block text-sm font-normal text-p-muted">Google Drive і YouTube</span>
          </summary>
          <div className="p-3">
      <Panel title={t.drive.title}>
        {via === "account" ? (
          <GoogleDriveConnectPanel
            connected={drive.connected}
            connectedAt={driveConnectedAt}
            uploadsFolderId={drive.uploadsFolderId}
            queryStatus={queryStatus}
            pasteHint={DRIVE_UPLOADS_FOLDER_PASTE_HINT}
            errorMessage={DRIVE_OAUTH_NOT_CONFIGURED_MESSAGE}
          />
        ) : (
          <p className="text-sm">{t.drive.onlyOwnAccount}</p>
        )}
      </Panel>
      <Panel title="YouTube-канал">
        {/* D-169: the channel, its queue, playlists and options live in the «Майстерня YouTube». */}
        <p className="text-sm">Канал, черга викладання, плейлисти й налаштування — у <a href="/parent/youtube" className="font-bold text-p-primary underline">Майстерні YouTube</a>.</p>
      </Panel>
          </div>
        </details>
        <details name="settings-group" className="rounded-3xl border-b-4 bg-p-surface open:col-span-full" style={{ borderColor: "var(--accent-voice)" }}>
          <summary className="cursor-pointer rounded-3xl px-5 py-4 font-bold" style={{ background: "color-mix(in srgb, var(--accent-voice) 13%, var(--p-surface))" }}>
            Навчальні матеріали<span className="mt-1 block text-sm font-normal text-p-muted">Перевірка якості та імпорт літератури</span>
          </summary>
          <div className="p-3">
      <Panel title={t.maintenance.title}>
        <ContentQaSweepPanel />
      </Panel>
      <Panel title={t.literatureExtraction.title}>
        <LiteratureExtractionPanel materials={literatureMaterials} />
      </Panel>
      <Panel title={t.literatureImport.title}>
        <LiteratureImportPanel materials={literatureMaterials} />
      </Panel>
          </div>
        </details>
      </div>
    </>
  );
}
