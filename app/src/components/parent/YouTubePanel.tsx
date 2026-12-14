import { disconnectYouTube, saveYouTubeOptions, tidyYouTubeChannel } from "@/app/actions/youtube";
import { parentButton } from "@/app/parent/ui";
import { PendingButton } from "./PendingButton";
import { YOUTUBE_PRIVACY, YOUTUBE_PRIVACY_LABELS, type YouTubePrivacy } from "@/lib/youtube-metadata";
import { DAILY_UPLOAD_CHOICES, dailyUploadLabel } from "@/lib/youtube-pacing";

const ERRORS: Record<string, string> = {
  denied: "YouTube не підключено: дозвіл не надано.",
  state: "Не вдалося підтвердити запит. Спробуйте підключити ще раз.",
  scope: "Google не дав дозволу на YouTube. Підключіть ще раз і поставте всі галочки на сторінці Google.",
  no_channel: "У цього Google-акаунта немає YouTube-каналу. Оберіть акаунт, у якому створено канал.",
  not_configured: "Підключення до Google ще не налаштовано на сервері.",
  revoked: "Доступ до YouTube втрачено. Натисніть «Підключити YouTube» ще раз.",
  quota: "YouTube тимчасово обмежив кількість змін на сьогодні. Спробуйте завтра.",
  failed: "Не вдалося підключити YouTube. Спробуйте ще раз.",
};

export interface YouTubePanelProps {
  channel: { title: string; handle: string | null; connectedAt: string | null; auto: boolean; privacy: YouTubePrivacy; daily: number; grade: number | null } | null;
  connected: boolean;
  error: string | null;
  /** D-150: the channel keeper's last run (after connecting and every night). */
  lessons: { onChannel: number; checking: number; held: { id: string; title: string }[]; remarks?: { id: string; title: string }[]; passed: number } | null;
  upkeep: { when: string; report?: { videos: number; descriptionsAdded: number; playlistsRenamed: number; markedForKids: number; section: boolean; failed: number; problem?: string }; error?: string } | null;
}

function upkeepText(u: NonNullable<YouTubePanelProps["upkeep"]>) {
  if (u.error) return u.error;
  const r = u.report!;
  const changes = [
    r.descriptionsAdded ? `додано описів: ${r.descriptionsAdded}` : "",
    r.playlistsRenamed ? `перейменовано плейлистів: ${r.playlistsRenamed}` : "",
    r.markedForKids ? `позначено як дитячі: ${r.markedForKids}` : "",
  ].filter(Boolean);
  return `Відео на каналі: ${r.videos}. ${changes.length ? `Зроблено: ${changes.join(", ")}.` : "Усе вже було в порядку."}${r.failed ? ` YouTube не дозволив змінити: ${r.failed}${r.problem ? ` (${r.problem})` : ""}.` : ""}`;
}

/** ADR-054: the family's YouTube channel: connect, automatic upload, tidy-up. */
export function YouTubePanel({ channel, connected, error, upkeep, lessons }: YouTubePanelProps) {
  const link = channel?.handle ? `https://www.youtube.com/${channel.handle}` : null;
  return (
    <div id="youtube" className="flex flex-col gap-3">
      <p className="text-sm font-bold">
        {channel ? <>Канал: {link ? <a className="underline" href={link} target="_blank" rel="noreferrer">{channel.title}</a> : channel.title}{channel.connectedAt ? ` (підключено ${channel.connectedAt})` : ""}</> : "YouTube: не підключено"}
      </p>
      <p className="text-[13px] text-p-muted">
        Коли ви натискаєте «Опублікувати дитині», урок сам з’являється на каналі: з описом, у плейлисті предмета й класу (наприклад «Історія · клас дитини»). Якщо урок переозвучено, на канал піде нова версія, а стара стане приватною. Нічого не видаляється.
      </p>
      <a href="/api/google/youtube/connect" className={channel ? "inline-flex min-h-11 items-center justify-center self-start rounded-xl border-2 border-p-primary px-4 text-[14px] font-bold text-p-primary" : `${parentButton} self-start`}>
        {channel ? "Підключити YouTube знову" : "▶ Підключити YouTube"}
      </a>
      {channel && (
        <>
          <form action={saveYouTubeOptions} className="flex flex-col gap-3 rounded-xl bg-p-bg px-3 py-3 text-[14px]">
            <label className="flex min-h-11 items-center gap-2.5">
              <input type="checkbox" name="auto" defaultChecked={channel.auto} className="h-5 w-5 accent-[var(--p-primary)]" />
              Викладати уроки на YouTube автоматично після публікації
            </label>
            <label className="flex flex-col gap-1">
              Нові уроки на каналі
              <select name="privacy" defaultValue={channel.privacy} className="min-h-11 rounded-lg border border-p-line bg-p-surface px-2">
                {YOUTUBE_PRIVACY.map(p => <option key={p} value={p}>{YOUTUBE_PRIVACY_LABELS[p]}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Скільки нових уроків викладати за добу
              <select name="daily" defaultValue={String(channel.daily)} className="min-h-11 rounded-lg border border-p-line bg-p-surface px-2">
                {DAILY_UPLOAD_CHOICES.map(n => <option key={n} value={n}>{dailyUploadLabel(n)}</option>)}
              </select>
              <span className="text-[13px] text-p-muted">Решта чекає своєї черги, тож нові відео з’являються на каналі щодня, а не пачкою за один день. Нова версія вже викладеного уроку йде одразу.</span>
            </label>
            <p className="text-[13px] text-p-muted">{channel.grade ? `Клас для плейлистів: ${channel.grade}-й (з поточного навчального року; новий рік — нові плейлисти).` : "Навчальний рік не задано, тому плейлисти будуть без класу."}</p>
            <span className="self-start"><PendingButton className={parentButton} pending="Зберігаю…">Зберегти</PendingButton></span>
          </form>
          <div className="flex flex-col gap-2 rounded-xl bg-p-bg px-3 py-3">
            <p className="text-[14px] font-bold">🤖 Порядок на каналі підтримується автоматично</p>
            <p className="text-[13px] text-p-muted">Щоночі й одразу після підключення: плейлисти «Предмет · {channel.grade ?? "N"}-й клас», опис до кожного відео, позначка «для дітей», розділ класу на головній. Перед викладанням кожен урок перевіряє незалежний ШІ-рецензент: факти, вік, картинки. Неточний урок виправляється сам або чекає. Нічого не видаляється.</p>
            {upkeep && (
              <p role="status" className={`text-[13px] font-bold ${upkeep.error ? "text-p-danger" : "text-p-success"}`}>
                Остання перевірка {upkeep.when}: {upkeepText(upkeep)}
              </p>
            )}
            {lessons && (
              <div className="text-[13px]">
                <p>Уроків на каналі: {lessons.onChannel}. Пройшли перевірку якості: {lessons.passed}.{lessons.checking ? ` Перевіряються або викладаються зараз: ${lessons.checking}.` : ""}</p>
                {!!lessons.remarks?.length && (
                  <>
                    <p className="font-bold">Викладено, але рецензент мав зауваження ({lessons.remarks.length}), звіт на сторінці уроку:</p>
                    <ul className="list-disc pl-5">
                      {lessons.remarks.map(l => <li key={l.id}><a className="underline" href={`/parent/studio/presentations/${l.id}`}>{l.title}</a></li>)}
                    </ul>
                  </>
                )}
                {!!lessons.held.length && (
                  <>
                    <p className="font-bold">Рецензент не пропустив ({lessons.held.length}), причини на сторінці уроку:</p>
                    <ul className="list-disc pl-5">
                      {lessons.held.map(l => <li key={l.id}><a className="underline" href={`/parent/studio/presentations/${l.id}`}>{l.title}</a></li>)}
                    </ul>
                  </>
                )}
              </div>
            )}
            <form action={tidyYouTubeChannel} className="self-start">
              <PendingButton className="text-[13px] underline" pending="Перевіряю канал…">Перевірити зараз</PendingButton>
            </form>
          </div>
          <form action={disconnectYouTube}>
            <button type="submit" className="text-[13px] underline">Відключити YouTube</button>
          </form>
        </>
      )}
      {connected && <p role="status" className="text-[13px] font-bold text-p-success">YouTube підключено.</p>}
      {error && <p role="alert" className="text-[13px] font-bold text-p-danger">{ERRORS[error] ?? ERRORS.failed}</p>}
    </div>
  );
}
