import { SectionTabs } from "@/components/parent/SectionTabs";
import { listLiteratureCandidateMaterials } from "@/app/actions/literature-extraction";
import { ContentQaSweepPanel } from "@/components/parent/ContentQaSweepPanel";
import { LiteratureExtractionPanel } from "@/components/parent/LiteratureExtractionPanel";
import { LiteratureImportPanel } from "@/components/parent/LiteratureImportPanel";
import { GoogleDriveConnectPanel, type DriveConnectQueryStatus } from "@/components/parent/GoogleDriveConnectPanel";
import { PinForm } from "@/components/parent/PinForm";
import { YouTubePanel } from "@/components/parent/YouTubePanel";
import { currentGrade, getYouTubeSettings } from "@/server/youtube/settings";
import { channelLessons } from "@/server/youtube/agent";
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

type Search = Promise<{ drive?: string; drive_error?: string; youtube?: string; youtube_error?: string; }>;
const KNOWN_ERRORS: DriveConnectQueryStatus[] = ["denied", "state", "not_configured", "failed"];

// The content_qa sweep can process the whole library and take a while
// (§ContentQaSweepPanel) — same generous budget as the books indexing
// routes and the lesson-generation pages (`(child)/subject/[id]`, etc.).
export const maxDuration = 300;

/** Settings (S0 part): the parent-mode PIN (US-1.5 KP-5) and its policy. */
export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const { familyId, via } = await requireParentAccess();
  const scope = forFamily(familyId);
  const [settings, timeZone, drive, query, literatureMaterials, youtube] = await Promise.all([
    loadParentSettings(scope),
    getFamilyTimezone(scope),
    getDriveConnectionStatus(familyId),
    searchParams,
    listLiteratureCandidateMaterials(familyId),
    getYouTubeSettings(familyId).catch(() => null),
  ]);
  const grade = youtube ? await currentGrade(familyId).catch(() => null) : null;
  const lessons = youtube ? await channelLessons(familyId).catch(() => null) : null;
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
      <SectionTabs section="family" />
      <PageTitle>{t.title}</PageTitle>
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
        {via === "account" ? (
          <YouTubePanel
            channel={youtube ? {
              title: youtube.channelTitle, handle: youtube.channelHandle, auto: youtube.auto, privacy: youtube.privacy, grade,
              connectedAt: new Intl.DateTimeFormat("uk-UA", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(youtube.connectedAt)),
            } : null}
            connected={query.youtube === "connected"}
            error={query.youtube_error ?? null}
            lessons={lessons}
            upkeep={youtube?.upkeep ? {
              ...youtube.upkeep,
              when: new Intl.DateTimeFormat("uk-UA", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(youtube.upkeep.at)),
            } : null}
          />
        ) : (
          <p className="text-sm">Підключити YouTube можна лише увійшовши своїм Google-акаунтом (не з режиму тата на планшеті).</p>
        )}
      </Panel>
      <Panel title={t.maintenance.title}>
        <ContentQaSweepPanel />
      </Panel>
      <Panel title={t.literatureExtraction.title}>
        <LiteratureExtractionPanel materials={literatureMaterials} />
      </Panel>
      <Panel title={t.literatureImport.title}>
        <LiteratureImportPanel materials={literatureMaterials} />
      </Panel>
    </>
  );
}
