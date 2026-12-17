import { dropDeckShort, makeDeckShort, publishDeckShort } from "@/app/actions/narrated-decks";
import { parentButton } from "@/app/parent/ui";
import { shortBusy, shortStale, type DeckShort } from "@/lib/youtube-short";
import { RefreshWhileBusy } from "./RefreshWhileBusy";

/**
 * D-211 (Alex 2026-12-17 «зроби, але з попереднім переглядом»): the lesson's YouTube Short on the
 * lesson page. Made on a button, watched here, uploaded only after «Опублікувати на YouTube».
 */
export function DeckShortPanel({ id, short, youtubeConnected }: { id: string; short: DeckShort | null | undefined; youtubeConnected: boolean }) {
  const busy = shortBusy(short);
  const stale = shortStale(short);
  const yt = short?.youtube;
  return <section aria-label="Шортс для YouTube" className="space-y-2 rounded-2xl border border-p-line bg-p-surface p-4">
    <h2 className="text-lg font-bold">Шортс для YouTube</h2>
    {busy && <RefreshWhileBusy />}
    {!short && <>
      <p className="text-sm">Вертикальний ролик до хвилини з найцікавішого моменту уроку: картинки й голос з цього уроку, зверху інтригуючий напис, у кінці «Повний урок — на каналі». ШІ лише вибирає момент (близько $0.01). На YouTube нічого не піде, доки ти не переглянеш шортс і не натиснеш «Опублікувати».</p>
      <form action={makeDeckShort.bind(null, id, false)}><button className={parentButton}>Зробити шортс</button></form>
    </>}
    {(short?.state === "planning" || short?.state === "rendering") && <p role="status">{short.state === "planning" ? "ШІ вибирає найцікавіший момент уроку…" : "Шортс збирається у вертикальне відео…"} Зазвичай це 1–3 хвилини, сторінка оновиться сама.</p>}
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
          <div className="flex flex-wrap items-center gap-2">
            {youtubeConnected ? <form action={publishDeckShort.bind(null, id)}><button className={parentButton}>{yt?.state === "error" ? "Спробувати викласти ще раз" : "Опублікувати на YouTube"}</button></form>
              : <p className="text-sm">Щоб викласти, підключіть YouTube-канал у Налаштуваннях.</p>}
            <form action={makeDeckShort.bind(null, id, true)}><button className={parentButton}>Інший фрагмент</button></form>
            <form action={dropDeckShort.bind(null, id)}><button className="underline">Прибрати шортс</button></form>
          </div>
        </>}
      {yt?.state === "ready" && <form action={makeDeckShort.bind(null, id, true)}><button className="underline text-sm">Зробити ще один шортс з іншого моменту</button></form>}
    </div>}
  </section>;
}
