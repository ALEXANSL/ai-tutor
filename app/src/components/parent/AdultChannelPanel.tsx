import { disconnectAdultYouTube } from "@/app/actions/youtube";
import { parentButton } from "@/app/parent/ui";

/**
 * D-228: the adult courses channel (@AI-TUTOR-EDU) next to the children's one. Its own Google consent
 * (with permission for our own subtitles); courses are put on it from each course's page.
 */
export function AdultChannelPanel({ channel, connected, canConnect }: {
  channel: { title: string; handle: string | null; connectedAt: string; courses: number } | null; connected: boolean; canConnect: boolean;
}) {
  const link = channel?.handle ? `https://www.youtube.com/${channel.handle}` : null;
  return <div id="adult-channel" className="flex scroll-mt-4 flex-col gap-3 text-sm">
    <p className="font-bold">{channel ? <>Канал: {link ? <a className="underline" href={link} target="_blank" rel="noreferrer">{channel.title}</a> : channel.title} (підключено {channel.connectedAt})</> : "Канал дорослих курсів: не підключено"}</p>
    <p className="text-[13px] text-p-muted">Сюди йдуть лише модулі курсів для дорослих, окремо від дитячого каналу. Кожен модуль отримує власні субтитри з тексту озвучки, розділи за слайдами, запити з відео в описі й місце в плейлисті свого курсу. Курс ставиш у чергу кнопкою «Викласти курс на YouTube» на сторінці курсу.</p>
    {canConnect ? <>
      <p className="text-[13px] text-p-muted">На сторінці Google обери акаунт або бренд-канал дорослих курсів (не дитячий) і постав усі галочки: одна з них дозволяє завантажувати субтитри.</p>
      <a href="/api/google/youtube/connect?channel=adult" className={channel ? "inline-flex min-h-11 items-center justify-center self-start rounded-xl border-2 border-p-primary px-4 text-[14px] font-bold text-p-primary" : `${parentButton} self-start`}>
        {channel ? "Підключити канал курсів знову" : "▶ Підключити канал дорослих курсів"}
      </a>
    </> : <p>Підключити канал можна лише увійшовши своїм Google-акаунтом (не з режиму тата на планшеті).</p>}
    {channel && canConnect && <form action={disconnectAdultYouTube}><button type="submit" className="text-[13px] underline">Відключити канал курсів</button></form>}
    {connected && <p role="status" className="text-[13px] font-bold text-p-success">Канал дорослих курсів підключено.</p>}
  </div>;
}
