import { disconnectAdultYouTube, setUpAdultYouTube } from "@/app/actions/youtube";
import { parentButton } from "@/app/parent/ui";

/**
 * D-228: the adult courses channel (@AI-TUTOR-EDU) next to the children's one. Its own Google consent
 * (with permission for our own subtitles); courses are put on it from each course's page.
 */
export function AdultChannelPanel({ channel, connected, canConnect, setup, wrongChannel }: {
  channel: { title: string; handle: string | null; connectedAt: string; courses: number } | null; connected: boolean; canConnect: boolean;
  /** D-232: whether the app has set the channel's About, keywords and watermark. */
  setup?: { at: string; error?: string } | null;
  /** D-232a: the parent picked another channel (e.g. the personal one) on Google's page. */
  wrongChannel?: boolean;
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
    {channel && <div className="flex flex-col gap-1 text-[13px]">
      <p>{!setup ? "Опис каналу, ключові слова й водяний знак ще не встановлені." : setup.error ? `Оформлення каналу: частину не вдалося встановити (${setup.error}).` : `Опис каналу, ключові слова й водяний знак встановлено (${setup.at}).`}</p>
      <p className="text-p-muted">Аватар, банер і назву каналу YouTube дозволяє змінити лише вручну в YouTube Studio.</p>
      <form action={setUpAdultYouTube}><button type="submit" className="underline">Оформити канал ще раз</button></form>
    </div>}
    {channel && canConnect && <form action={disconnectAdultYouTube}><button type="submit" className="text-[13px] underline">Відключити канал курсів</button></form>}
    {wrongChannel && <p role="alert" className="text-[13px] font-bold text-p-danger">На сторінці Google обрано не той канал. Курси для дорослих викладаються лише на AI-TUTOR-EDU: натисніть «Підключити» ще раз і в списку каналів оберіть саме AI-TUTOR-EDU (не особистий канал з вашим іменем).</p>}
    {connected && <p role="status" className="text-[13px] font-bold text-p-success">Канал дорослих курсів підключено.</p>}
  </div>;
}
