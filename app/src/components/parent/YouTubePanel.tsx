import { disconnectYouTube, saveYouTubeOptions, tidyYouTubeChannel } from "@/app/actions/youtube";
import { parentButton } from "@/app/parent/ui";
import { PendingButton } from "./PendingButton";
import { YOUTUBE_PRIVACY, YOUTUBE_PRIVACY_LABELS, type YouTubePrivacy } from "@/lib/youtube-metadata";

const ERRORS: Record<string, string> = {
  denied: "YouTube не підключено: дозвіл не надано.",
  state: "Не вдалося підтвердити запит. Спробуйте підключити ще раз.",
  scope: "Google не дав дозволу на YouTube. Підключіть ще раз і поставте всі галочки на сторінці Google.",
  no_channel: "У цього Google-акаунта немає YouTube-каналу. Оберіть акаунт, у якому створено канал.",
  not_configured: "Підключення до Google ще не налаштовано на сервері.",
  revoked: "Доступ до YouTube втрачено. Натисніть «Підключити YouTube» ще раз.",
  quota: "YouTube тимчасово обмежив кількість змін на сьогодні. Спробуйте завтра.",
  tidy: "Не вдалося навести порядок на каналі. Спробуйте ще раз трохи пізніше.",
  failed: "Не вдалося підключити YouTube. Спробуйте ще раз.",
};

export interface YouTubePanelProps {
  channel: { title: string; handle: string | null; connectedAt: string | null; auto: boolean; privacy: YouTubePrivacy; grade: number | null } | null;
  connected: boolean;
  error: string | null;
  tidy: number[] | null;
  /** YouTube's own words about what it refused, so the cause is visible without server logs. */
  problem: string | null;
}

/** ADR-054: the family's YouTube channel: connect, automatic upload, tidy-up. */
export function YouTubePanel({ channel, connected, error, tidy, problem }: YouTubePanelProps) {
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
            <p className="text-[13px] text-p-muted">{channel.grade ? `Клас для плейлистів: ${channel.grade}-й (з поточного навчального року; новий рік — нові плейлисти).` : "Навчальний рік не задано, тому плейлисти будуть без класу."}</p>
            <span className="self-start"><PendingButton className={parentButton} pending="Зберігаю…">Зберегти</PendingButton></span>
          </form>
          <form action={tidyYouTubeChannel} className="flex flex-col gap-2">
            <p className="text-[13px] text-p-muted">Навести порядок: плейлисти отримають назви «Предмет · {channel.grade ?? "N"}-й клас», відео без опису отримають опис, усі уроки позначаться як дитячі й освітні, на головній каналу з’явиться розділ класу. Нічого не видаляється, доступ до відео не змінюється. Безкоштовно.</p>
            <span className="self-start"><PendingButton className={parentButton} pending="Наводжу порядок…">🧹 Навести порядок на каналі</PendingButton></span>
          </form>
          <form action={disconnectYouTube}>
            <button type="submit" className="text-[13px] underline">Відключити YouTube</button>
          </form>
        </>
      )}
      {connected && <p role="status" className="text-[13px] font-bold text-p-success">YouTube підключено.</p>}
      {tidy && (
        <p role="status" className="rounded-xl border-2 border-p-success px-3 py-2 text-[14px] font-bold text-p-success">
          Готово. Відео на каналі: {tidy[0]}. Додано описів: {tidy[1]}. Перейменовано плейлистів: {tidy[2]}. Позначено як дитячі: {tidy[3]}. {tidy[4] ? "Розділ класу на головній оновлено." : "Розділ класу на головній YouTube не дозволив створити."}
          {tidy[5] ? ` Не вдалося змінити: ${tidy[5]}.` : ""}
        </p>
      )}
      {problem && <p className="text-[13px] text-p-muted">Відповідь YouTube: {problem}</p>}
      {error && <p role="alert" className="text-[13px] font-bold text-p-danger">{ERRORS[error] ?? ERRORS.failed}</p>}
    </div>
  );
}
