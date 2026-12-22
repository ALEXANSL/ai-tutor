"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { DeckPlayer } from "@/components/decks/DeckPlayer";
import { LessonVoicePanel } from "@/components/voice/LessonVoicePanel";
import { stopCurrentlyPlaying } from "@/components/shared/singleAudioPlayback";
import type { HubStorage } from "@/lib/lesson-hub/contracts";
import { hubAvailability } from "@/lib/lesson-hub/policy";
import { hubView, readHubProgress, saveHubProgress, type HubProgress, type HubView } from "@/lib/lesson-hub";
import { subjectBrand } from "@/lib/subject-brand";
import type { LessonHubData } from "@/server/lesson-hub/load";
import { Mission } from "./Mission";
import { TileArt } from "./TileArt";

const TITLES: Record<HubView, string> = { lesson: "Урок", mission: "Місія Вогника", chat: "Діалог із ШІ", homework: "Домашня робота" };
/** Tile colours of the mockup: fixed pastels with dark ink in both themes. */
const COLOURS: Record<HubView, [string, string]> = { lesson: ["#c7e7ff", "#a1ccec"], mission: ["#ffe6a5", "#f5cb70"], chat: ["#e0d8ff", "#c8baf9"], homework: ["#baf0e4", "#8ad9c9"] };
const noSubscription = () => () => {};
const chip = "inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-line bg-surface px-4 text-sm font-bold transition active:scale-95";

/** One tile's sound never leaks into another: the page address keeps its path, so the route-change rule alone would not fire. */
function silence() {
  window.dispatchEvent(new Event("lesson-navigation"));
  stopCurrentlyPlaying();
  document.querySelectorAll<HTMLMediaElement>("audio, video").forEach(media => media.pause());
}
const questionsWord = (n: number) => n % 10 === 1 && n % 100 !== 11 ? "питання" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "питання" : "питань";
const dayLabel = (day: string) => new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

export interface LessonHubProps {
  id: string; version: number; title: string; subject: { id: string; name: string };
  slides: { narration: string; heading: string | null }[];
  data: LessonHubData; storage: HubStorage;
}
export function LessonHub({ id, version, title, subject, slides, data, storage }: LessonHubProps) {
  const requested = hubView(useSearchParams().get("view"));
  const available = hubAvailability(data);
  const tiles = (Object.keys(TITLES) as HubView[]).filter(view => available[view]);
  // With nothing beside the presentation a screen of one tile would only be an extra click.
  const single = tiles.length === 1;
  const view: HubView | null = single ? "lesson" : requested && available[requested] ? requested : null;
  // localStorage exists only in the browser: the server render shows a lesson that has not been started.
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  const saved = useMemo(() => inBrowser ? readHubProgress(storage.progressKey, slides.length, storage.quizRevision) : null, [inBrowser, storage, slides.length]);
  const [changed, setProgress] = useState<HubProgress | null>(null);
  const progress = changed ?? saved;
  const [finished, setFinished] = useState(false);
  const cameFromTiles = useRef(false);
  useEffect(() => { window.scrollTo?.(0, 0); }, [view]);
  function update(change: (current: HubProgress) => HubProgress) {
    setProgress(current => { const next = change(current ?? readHubProgress(storage.progressKey, slides.length, storage.quizRevision)); saveHubProgress(storage.progressKey, next, storage.quizRevision); return next; });
  }
  function open(next: HubView) {
    silence(); setFinished(false);
    const url = `${window.location.pathname}?view=${next}`;
    if (view) window.history.replaceState(null, "", url);
    else { cameFromTiles.current = true; window.history.pushState(null, "", url); }
  }
  function close() {
    silence();
    if (cameFromTiles.current) { cameFromTiles.current = false; window.history.back(); }
    else window.history.replaceState(null, "", window.location.pathname);
  }

  const seen = progress?.seen ?? 0, percent = slides.length ? Math.round(seen / slides.length * 100) : 0;
  const whole = seen >= slides.length, slide = progress?.slide ?? 0;
  const brand = subjectBrand(subject.name);
  const note: Record<HubView, string> = {
    lesson: seen ? `${seen} з ${slides.length} слайдів` : `${slides.length} слайдів`,
    mission: progress?.mission ? `Правильно ${progress.mission.right} з ${progress.mission.total}` : `${data.questions.length} ${questionsWord(data.questions.length)}`,
    chat: "Текст і голос",
    homework: data.homework?.items.length ? `У щоденнику: ${data.homework.items.length}` : "Своє завдання",
  };
  const action: Record<HubView, string> = { lesson: whole ? "Переглянути" : seen ? "Продовжити" : "Почати", mission: progress?.mission ? "Ще раз" : "Почати", chat: "Запитати", homework: "До завдання" };
  const heading = slides[slide]?.heading;
  const starters = seen
    ? [heading ? `Поясни простіше: «${heading}»` : "Поясни цю тему простіше", heading ? `Наведи приклад із життя: «${heading}»` : "Наведи приклад із життя", "Постав мені запитання за цією темою"]
    : ["Про що цей урок?", "Поясни цю тему простіше", "Наведи приклад із життя"];

  return <main className="mx-auto max-w-5xl space-y-4 p-4 pb-28">
    <nav aria-label="Навігація уроку" className="flex flex-wrap items-center gap-2">
      <Link href="/today" data-lesson-alarm className="inline-flex min-h-11 items-center rounded-full bg-danger px-4 text-sm font-bold text-white">🚨 Тривога</Link>
      {view && !single ? <button type="button" onClick={close} className={chip}>← До плиток</button> : <Link href={`/subject/${subject.id}`} className={chip}>← До уроків</Link>}
      {view && !single && <span className="hidden font-extrabold sm:inline">{TITLES[view]}</span>}
      <span className="grow" />
      {view === "lesson" && available.chat && <button type="button" onClick={() => open("chat")} className={chip}>💬 Запитати</button>}
      {view === "chat" && <button type="button" onClick={() => open("lesson")} className={chip}>▶ До слайда {slide + 1}</button>}
      {!view && data.lesson && <Link href={data.lesson.href} className={chip}>📖 Текст уроку</Link>}
    </nav>

    {!view && <>
      <header className="relative overflow-hidden rounded-3xl bg-[#242044] p-4 text-white sm:p-7">
        <div className="max-w-[72%]">
          <p className="mb-2 inline-flex items-center gap-2 text-sm font-bold text-[#cfe8ff]"><span className="h-3 w-3 rounded-full" style={{ background: brand.color }} aria-hidden="true" />{subject.name}</p>
          <h1 className="text-xl leading-tight font-bold break-words sm:text-3xl">{title}</h1>
          <div className="mt-4 flex items-center gap-3"><div className="h-2.5 max-w-xs flex-1 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-[#52dac7]" style={{ width: `${percent}%` }} /></div><span className="text-sm font-bold">Урок · {percent}%</span></div>
        </div>
        <Vohnyk mood={whole ? "joy" : "calm"} className="absolute right-[3%] bottom-3 h-24 w-24 sm:h-36 sm:w-36" />
      </header>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {tiles.map((tile, i) => <button key={tile} type="button" data-tile={tile} onClick={() => open(tile)} style={{ background: COLOURS[tile][0], boxShadow: `0 5px 0 ${COLOURS[tile][1]}` }}
          className={"group relative flex min-h-44 flex-col items-start justify-between gap-1.5 overflow-hidden rounded-3xl p-3.5 text-left text-[#211e40] transition active:translate-y-0.5 sm:min-h-52 sm:p-6 " + (i === 0 && tiles.length % 2 ? "col-span-2" : "")}>
          <span className="order-3 text-sm font-bold sm:order-none">{note[tile]}</span>
          <TileArt view={tile} className="order-1 h-14 w-14 sm:order-none transition-transform motion-safe:group-hover:scale-105 sm:absolute sm:top-1/2 sm:right-5 sm:h-32 sm:w-32 sm:-translate-y-1/2" />
          <span className="order-2 text-lg leading-tight font-extrabold sm:order-none sm:max-w-[60%] sm:text-2xl">{TITLES[tile]}</span>
          <span className="order-4 rounded-full bg-white/80 px-3.5 py-1.5 text-sm font-bold whitespace-nowrap sm:order-none sm:px-4 sm:py-2">{action[tile]} <span aria-hidden="true">→</span></span>
        </button>)}
      </div>
    </>}

    {view === "lesson" && <>
      <h1 className="text-xl font-bold sm:text-2xl">{title}</h1>
      {single && data.lesson && <Link href={data.lesson.href} className={chip}>📖 Текст уроку</Link>}
      {/* The saved slide is known only in the browser: the player waits for it instead of jumping. */}
      {progress && <DeckPlayer id={id} version={version} scripts={slides.map(item => item.narration)} start={progress.slide}
        onSlide={index => { setFinished(false); update(current => ({ ...current, slide: index, seen: Math.max(current.seen, index + 1) })); }}
        onFinished={() => { update(current => ({ ...current, slide: 0 })); setFinished(true); }} />}
      {finished && !single && <div role="status" className="flex flex-wrap items-center gap-3 rounded-3xl bg-secondary/20 p-4"><Vohnyk mood="joy" sparks={false} className="h-14 w-14" /><strong className="grow">Урок переглянуто!</strong>
        {available.mission && <button type="button" onClick={() => open("mission")} className="min-h-12 rounded-full bg-primary px-5 font-bold text-white">Місія Вогника →</button>}
        <button type="button" onClick={close} className={chip}>До плиток</button></div>}
    </>}

    {view === "mission" && <Mission questions={data.questions} onResult={mission => update(current => ({ ...current, mission }))} onHomework={available.homework ? () => open("homework") : undefined} />}

    {view === "chat" && data.dialogue && <LessonVoicePanel target={data.dialogue.target} textChat={{ subjectId: data.dialogue.subjectId, topicId: data.dialogue.topicId }} hub={{ starters }} />}

    {view === "homework" && data.homework && <div className="space-y-4">
      {data.homework.items.length > 0 && <section aria-labelledby="hub-diary" className="space-y-3">
        <h2 id="hub-diary" className="text-xl font-bold">Завдання зі щоденника</h2>
        <ul className="grid gap-3 sm:grid-cols-2">{data.homework.items.map(item => <li key={item.id}><Link href={item.href} className="flex h-full flex-col gap-2 rounded-3xl border-2 border-line bg-surface p-4 transition hover:border-primary">
          <span className="text-sm font-bold text-muted">{item.due === "На сьогодні" ? item.due : `На ${dayLabel(item.day)}`}</span>
          <span className="line-clamp-4 grow font-bold break-words whitespace-pre-line">{item.text}</span>
          <span className="font-extrabold">Виконати <span aria-hidden="true">→</span></span>
        </Link></li>)}</ul>
      </section>}
      <section className="flex flex-wrap items-center gap-4 rounded-3xl bg-surface p-5">
        <TileArt view="homework" className="h-20 w-20 flex-none" />
        <div className="min-w-0 flex-1 basis-60"><h2 className="text-xl font-bold">Своє завдання</h2><p>Впиши умову або додай фото. Репетитор уже знає тему уроку.</p></div>
        <Link href={data.homework.ownHref} className="inline-flex min-h-12 items-center rounded-full bg-primary px-6 font-bold text-white">Відкрити →</Link>
      </section>
      <Link href="/school" className="inline-block py-2 font-bold underline">Весь щоденник і ДЗ</Link>
    </div>}
  </main>;
}
