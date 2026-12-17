import { dropDeckShort, makeDeckShort, publishDeckShort } from "@/app/actions/narrated-decks";
import { parentButton } from "@/app/parent/ui";
import { shortBusy, shortStale, type DeckShort } from "@/lib/youtube-short";
import { RefreshWhileBusy } from "./RefreshWhileBusy";

/**
 * D-211/D-214: the lesson's YouTube Short. Alex 2026-12-17 («який сенс в ручному управлінні?»):
 * once the lesson is on the channel the team decides itself whether a moment deserves a Short, makes it
 * and uploads it. This panel shows what happened and offers the few things left to the parent.
 */
export function DeckShortPanel({ id, short, youtubeConnected }: { id: string; short: DeckShort | null | undefined; youtubeConnected: boolean }) {
  const busy = shortBusy(short);
  const stale = shortStale(short);
  const yt = short?.youtube;
  return <section aria-label="Шортс для YouTube" className="space-y-2 rounded-2xl border border-p-line bg-p-surface p-4">
    <h2 className="text-lg font-bold">Шортс для YouTube</h2>
    {busy && <RefreshWhileBusy />}
    {!short && <>
      <p className="text-sm">Коли урок з’явиться на каналі, команда ШІ сама вирішить, чи є в ньому момент для шортса, зробить його з картинок і голосу уроку й викладе слідом (не більше кількох на тиждень).</p>
      <form action={makeDeckShort.bind(null, id, false)}><button className="underline text-sm">Зробити шортс зараз</button></form>
    </>}
    {short?.state === "skipped" && <>
      <p className="text-sm">Шортса з цього уроку не буде: {short.reason || "команда не знайшла моменту, вартого окремого ролика."}</p>
      <form action={makeDeckShort.bind(null, id, false)}><button className="underline text-sm">Зробити шортс все одно</button></form>
    </>}
    {(short?.state === "planning" || short?.state === "rendering") && <p role="status">{short.state === "planning" ? "Команда вибирає найцікавіший момент уроку…" : "Шортс збирається у вертикальне відео…"} Після цього він сам піде на YouTube.</p>}
    {stale && <form action={makeDeckShort.bind(null, id, false)}><button className={parentButton}>Спробувати ще раз</button></form>}
    {short?.state === "error" && <>
      <p role="alert">{short.error || "Шортс не вдалося зробити."}</p>
      <div className="flex flex-wrap gap-2">
        <form action={makeDeckShort.bind(null, id, false)}><button className={parentButton}>Спробувати ще раз</button></form>
        <form action={dropDeckShort.bind(null, id)}><button className="underline">Прибрати</button></form>
      </div>
    </>}
    {short?.state === "ready" && <div className="space-y-3">
      <video key={short.at} className="aspect-[9/16] w-full max-w-[18rem] rounded-xl bg-black" controls playsInline preload="metadata" src={`/api/presentations/${id}/short.mp4?preview=1&v=${encodeURIComponent(short.at)}`} />
      <p><span className="font-semibold">Назва на YouTube:</span> {short.title}</p>
      <p className="text-sm">Слайди уроку: {short.slides.map(n => n + 1).join(", ")}{short.seconds ? ` · ${short.seconds} с` : ""}</p>
      {yt?.state === "pending" ? <p role="status">Шортс викладається на YouTube у фоні.{yt.error ? ` ${yt.error}` : ""}</p>
        : yt?.state === "ready" && yt.videoId ? <p>На YouTube: <a className="underline" href={`https://www.youtube.com/shorts/${yt.videoId}`} target="_blank" rel="noreferrer">дивитися шортс</a></p>
        : <>
          {yt?.state === "error" && <p role="alert">{yt.error}</p>}
          {youtubeConnected ? <form action={publishDeckShort.bind(null, id)}><button className={parentButton}>{yt?.state === "error" ? "Спробувати викласти ще раз" : "Викласти на YouTube"}</button></form>
            : <p className="text-sm">Щоб шортс пішов на канал, підключіть YouTube у Налаштуваннях.</p>}
        </>}
      {yt?.state !== "pending" && <div className="flex flex-wrap gap-3 text-sm">
        <form action={makeDeckShort.bind(null, id, true)}><button className="underline">{yt?.state === "ready" ? "Ще один шортс з іншого моменту" : "Інший фрагмент"}</button></form>
        {yt?.state !== "ready" && <form action={dropDeckShort.bind(null, id)}><button className="underline">Прибрати шортс</button></form>}
      </div>}
    </div>}
  </section>;
}
