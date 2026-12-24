"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { DeckPlayer } from "@/components/decks/DeckPlayer";
import { deckHistoryAction, deckQuestionAction } from "@/app/actions/deck-tutor";
import type { DialogueApi } from "@/lib/lesson-hub/dialogue";
import { HubDialogue } from "./dialogue/HubDialogue";
import { stopCurrentlyPlaying } from "@/components/shared/singleAudioPlayback";
import type { HubStorage, MissionSlot } from "@/lib/lesson-hub/contracts";
import { hubAvailability } from "@/lib/lesson-hub/policy";
import { hubView, latestHubProgress, readHubProgress, saveHubProgress, type HubHomework, type HubProgress, type HubView } from "@/lib/lesson-hub";
import { subjectBrand } from "@/lib/subject-brand";
import type { LessonHubData } from "@/server/lesson-hub/load";
import type { ResumePoint } from "@/server/lesson-hub/playback";
import { createPlaybackSync, type SyncState } from "./playbackSync";
import { isClosed, Mission } from "./Mission";
import { HubTile, type TileState } from "./HubTile";
import { ModuleBoundary } from "./ModuleBoundary";
import { TileArt } from "./TileArt";

const TITLES: Record<HubView, string> = { lesson: "Урок", mission: "Місія Вогника", chat: "Діалог із ШІ", homework: "Домашня робота" };
const noSubscription = () => () => {};
const chip = "inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-line bg-surface px-4 text-sm font-bold transition active:scale-95";

/** One tile's sound never leaks into another: the page address keeps its path, so the route-change rule alone would not fire. */
function silence() {
  window.dispatchEvent(new Event("lesson-navigation"));
  stopCurrentlyPlaying();
  document.querySelectorAll<HTMLMediaElement>("audio, video").forEach(media => media.pause());
}
/** 1 слайд, 2 слайди, 5 слайдів. */
const plural = (n: number, one: string, few: string, many: string) => n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;
const questionsWord = (n: number) => plural(n, "питання", "питання", "питань");
const dayLabel = (day: string) => new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

function HomeworkCards({ title, items }: { title: string; items: HubHomework[] }) {
  if (!items.length) return null;
  return <section className="space-y-3">
    <h2 className="text-xl font-bold">{title}</h2>
    <ul className="grid gap-3 sm:grid-cols-2">{items.map(item => <li key={item.id}><Link href={item.href} className="flex h-full flex-col gap-2 rounded-3xl border-2 border-line bg-surface p-4 transition hover:border-primary">
      <span className="text-sm font-bold text-muted">{item.due === "На сьогодні" ? item.due : `На ${dayLabel(item.day)}`}</span>
      <span className="line-clamp-4 grow font-bold break-words whitespace-pre-line">{item.text}</span>
      <span className="font-extrabold">Виконати <span aria-hidden="true">→</span></span>
    </Link></li>)}</ul>
  </section>;
}
export interface LessonHubProps {
  id: string; version: number; title: string; subject: { id: string; name: string };
  slides: { narration: string; heading: string | null }[];
  data: Omit<LessonHubData, "questions">; storage: HubStorage;
  /** What is already done in «Місія Вогника», without the questions. Empty: the lesson has none. */
  mission: MissionSlot[];
  /** The position saved on the server, null when there is none or it cannot be read. */
  resume?: ResumePoint | null;
}
export function LessonHub({ id, version, title, subject, slides, data, storage, mission: startSlots, resume = null }: LessonHubProps) {
  const router = useRouter();
  const requested = hubView(useSearchParams().get("view"));
  const available = hubAvailability({ ...data, mission: startSlots });
  const tiles = (Object.keys(TITLES) as HubView[]).filter(view => available[view]);
  // With nothing beside the presentation a screen of one tile would only be an extra click.
  const single = tiles.length === 1;
  const view: HubView | null = single ? "lesson" : requested && available[requested] ? requested : null;
  // localStorage exists only in the browser: the server render shows a lesson that has not been started.
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  const stored = () => latestHubProgress(readHubProgress(storage.progressKey, slides.length), resume);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per visit: later changes come from this screen
  const saved = useMemo(() => inBrowser ? stored() : null, [inBrowser, storage, slides.length]);
  const [changed, setProgress] = useState<HubProgress | null>(null);
  const progress = changed ?? saved;
  const [mission, setMission] = useState(startSlots);
  const [finished, setFinished] = useState(false);
  const [restarts, setRestarts] = useState(0);
  const cameFromTiles = useRef(false);
  // Keyboard and screen reader follow the switch: into the opened part, and back to the tile it came from.
  const part = useRef<HTMLElement>(null), tileRefs = useRef<Partial<Record<HubView, HTMLButtonElement | null>>>({});
  const shown = useRef(view);
  useEffect(() => {
    const before = shown.current;
    if (before === view) return;
    shown.current = view;
    window.scrollTo?.(0, 0);
    (view ? part.current : before && tileRefs.current[before])?.focus({ preventScroll: true });
  }, [view]);
  const closeRef = useRef(() => {});
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    if (!view || single) return;
    const onKey = (event: KeyboardEvent) => {
      // Escape first leaves the full screen or the field she is typing in.
      if (event.key !== "Escape" || event.defaultPrevented || document.fullscreenElement || (event.target as HTMLElement | null)?.closest?.("textarea, input, select, dialog")) return;
      closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [view, single]);
  function update(change: (current: HubProgress) => HubProgress) {
    setProgress(current => { const next = change(current ?? saved ?? stored()); saveHubProgress(storage.progressKey, next); return next; });
  }
  // Child Hub T7: the position and what was played also go to the server, for her other devices.
  const [offline, setOffline] = useState(false);
  const synced = useRef<(state: SyncState) => void>(() => {});
  useEffect(() => { synced.current = state => {
    setOffline(state.status !== "saved");
    if (state.status === "saved") update(current => ({ ...current, unsaved: false, revision: state.owner ? state.revision : undefined }));
  }; });
  const [sync] = useState(() => createPlaybackSync(id, storage.contentVersion, state => synced.current(state)));
  useEffect(() => { const retry = () => sync.retry(); window.addEventListener("online", retry); return () => window.removeEventListener("online", retry); }, [sync]);
  /** Only the place moves: what she has watched stays watched. */
  function restart() {
    silence(); setFinished(false); setRestarts(count => count + 1);
    update(current => ({ ...current, slide: 0, ms: 0, unsaved: true }));
    // The button goes away with the press; the keyboard stays in the lesson.
    part.current?.focus({ preventScroll: true });
  }
  // The old player reports its last stretch while it goes away. The new place is said after that, or that report would win.
  const placeAtStart = useRef(() => {});
  useEffect(() => { placeAtStart.current = () => {
    update(current => ({ ...current, slide: 0, ms: 0, unsaved: true }));
    sync.push({ slide: 0, fromMs: 0, toMs: 0, rate: 1, started: true });
  }; });
  useEffect(() => { if (restarts) placeAtStart.current(); }, [restarts]);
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
  const right = mission.filter(slot => slot.status === "mastered").length, started = mission.some(slot => slot.status !== "new");
  const ownTasks = data.homework?.items.filter(item => item.own).length ?? 0;
  const works = data.homework?.works ?? [], unfinished = works.some(work => work.state === "running");
  const missionDone = mission.length > 0 && mission.every(isClosed);
  const brand = subjectBrand(subject.name);
  const note: Record<HubView, string> = {
    lesson: seen ? `${seen} з ${slides.length} слайдів` : `${slides.length} ${plural(slides.length, "слайд", "слайди", "слайдів")}`,
    mission: started ? `Правильно ${right} з ${mission.length}` : `${mission.length} ${questionsWord(mission.length)}`,
    chat: "Текст і голос",
    homework: unfinished ? "Відповідь готується" : ownTasks ? `До цього уроку: ${ownTasks}` : data.homework?.items.length ? `У щоденнику: ${data.homework.items.length}` : works.length ? `Моїх робіт: ${works.length}${works.length === 6 ? "+" : ""}` : "Своє завдання",
  };
  const action: Record<HubView, string> = { lesson: whole ? "Ще раз" : seen ? "Продовжити" : "Почати", mission: missionDone ? "Ще раз" : started ? "Продовжити" : "Почати", chat: "Запитати", homework: works.length ? "Продовжити" : "До завдання" };
  const state: Record<HubView, TileState> = { lesson: whole ? "done" : seen ? "active" : "new", mission: missionDone ? "done" : started ? "active" : "new", chat: "new", homework: works.length ? "active" : "new" };
  const heading = slides[slide]?.heading;
  // The question keeps the slide it was asked on, so the place comes with it, not from here.
  const talk = (at: number) => ({ target: { kind: "deck" as const, deckId: id, slide: at }, contentVersion: storage.contentVersion });
  const api: DialogueApi = { history: () => deckHistoryAction(talk(slide)), ask: ({ slide: at, ...turn }) => deckQuestionAction({ ...talk(at), ...turn }) };

  return <main className="mx-auto max-w-5xl space-y-4 p-4 pb-28">
    <nav aria-label="Навігація уроку" className="flex flex-wrap items-center gap-2">
      <Link href="/today" data-lesson-alarm className="inline-flex min-h-12 items-center rounded-full bg-danger px-4 text-sm font-bold text-white">🚨 Тривога</Link>
      {view && !single ? <button type="button" onClick={close} className={chip}>← До плиток</button> : <Link href={`/subject/${subject.id}`} className={chip}>← До уроків</Link>}
      {view && !single && <span className="hidden font-extrabold sm:inline" aria-hidden="true">{TITLES[view]}</span>}
      <span className="grow" />
      {view === "lesson" && available.chat && <button type="button" onClick={() => open("chat")} className={chip}>💬 Запитати</button>}
      {view === "chat" && <button type="button" onClick={() => open("lesson")} className={chip}>▶ До слайда {slide + 1}</button>}
      {!view && data.lesson && <Link href={data.lesson.href} className={chip}>📖 Текст уроку</Link>}
    </nav>

    {!view && <div className="hub-enter space-y-4">
      <header className="relative overflow-hidden rounded-3xl bg-[#242044] p-4 text-white sm:p-7">
        <div className="min-[22rem]:max-w-[72%]">
          <p className="mb-2 inline-flex items-center gap-2 text-sm font-bold text-[#cfe8ff]"><span className="h-3 w-3 rounded-full" style={{ background: brand.color }} aria-hidden="true" />{subject.name}</p>
          <h1 className="text-lg leading-tight font-bold break-words hyphens-auto sm:hyphens-none min-[22rem]:text-xl sm:text-3xl">{title}</h1>
          <div className="mt-4 flex items-center gap-3"><div className="h-2.5 max-w-xs flex-1 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-[#52dac7]" style={{ width: `${percent}%` }} /></div><span className="text-sm font-bold">Урок · {percent}%</span></div>
        </div>
        <Vohnyk mood={whole ? "joy" : "calm"} className="hub-hello absolute hidden min-[22rem]:block right-[3%] bottom-3 h-24 w-24 sm:h-36 sm:w-36" />
      </header>
      <div className="grid grid-cols-1 gap-3 min-[19rem]:grid-cols-2 sm:gap-4">
        {tiles.map((tile, i) => <HubTile key={tile} ref={element => { tileRefs.current[tile] = element; }} view={tile} title={TITLES[tile]} note={note[tile]} action={action[tile]} state={state[tile]} wide={i === 0 && tiles.length % 2 === 1} onOpen={() => open(tile)} />)}
      </div>
    </div>}

    {view && <section key={view} ref={part} tabIndex={-1} aria-label={TITLES[view]} className="hub-enter space-y-4 outline-none"><ModuleBoundary>
      {view === "lesson" && <>
        <h1 className="text-xl font-bold sm:text-2xl">{title}</h1>
        {data.failed && <div role="status" className="flex flex-wrap items-center gap-3 rounded-3xl bg-surface p-4"><p className="grow font-bold">Місія, діалог і домашня робота зараз не завантажилися. Урок можна дивитися.</p><button type="button" onClick={() => router.refresh()} className={chip}>Спробувати ще раз</button></div>}
        {progress && progress.slide > 0 && <button type="button" onClick={restart} className={chip}>↺ З початку</button>}
        {single && data.lesson && <Link href={data.lesson.href} className={chip}>📖 Текст уроку</Link>}
        {/* The saved slide is known only in the browser: the player waits for it instead of jumping. */}
        {progress && <DeckPlayer key={restarts} id={id} version={version} scripts={slides.map(item => item.narration)} start={progress.slide} startMs={progress.ms}
          onPlayback={heard => { update(current => ({ ...current, slide: heard.slide, ms: Math.round(heard.toMs), unsaved: true })); sync.push(heard); }}
          onSlide={index => { setFinished(false); update(current => ({ ...current, slide: index, ms: index === current.slide ? current.ms : 0, seen: Math.max(current.seen, index + 1) })); }}
          onFinished={() => { update(current => ({ ...current, slide: 0, ms: 0 })); setFinished(true); }} />}
        {offline && <p role="status" className="text-center text-sm font-bold text-muted">Місце в уроці поки збережено лише на цьому пристрої.</p>}
        {finished && !single && <div role="status" className="flex flex-wrap items-center gap-3 rounded-3xl bg-secondary/20 p-4"><Vohnyk mood="joy" sparks={false} className="h-14 w-14" /><strong className="grow">Урок переглянуто!</strong>
          {available.mission && <button type="button" onClick={() => open("mission")} className="min-h-12 rounded-full bg-primary px-5 font-bold text-white">Місія Вогника →</button>}
          <button type="button" onClick={close} className={chip}>До плиток</button></div>}
      </>}

      {view === "mission" && <Mission deckId={id} quizRevision={storage.quizRevision} onSlots={setMission} onHomework={available.homework ? () => open("homework") : undefined} />}

      {view === "chat" && data.dialogue && progress && <HubDialogue {...talk(slide)} heading={heading ?? null} api={api} draftKey={storage.draftKey} />}

      {view === "homework" && data.homework && <div className="space-y-4">
        {works.length > 0 && <section className="space-y-3"><h2 className="text-xl font-bold">Мої роботи</h2>
          <ul className="grid gap-3 sm:grid-cols-2">{works.map(work => <li key={work.id}><Link href={work.href} className="flex h-full min-h-12 flex-col gap-1 rounded-3xl border-2 border-line bg-surface p-4 transition hover:border-primary">
            <span className="line-clamp-2 grow font-bold break-words">{work.title}</span><span className="font-bold text-muted">{work.state === "running" ? "Готується…" : work.state === "failed" ? "Потрібна увага" : "Збережено"}</span></Link></li>)}</ul></section>}
        <HomeworkCards title="До цього уроку" items={data.homework.items.filter(item => item.own)} />
        <HomeworkCards title={data.homework.items.some(item => item.own) ? "Інші завдання з предмета" : "Завдання з предмета. Обери своє"} items={data.homework.items.filter(item => !item.own)} />
        <section className="flex flex-wrap items-center gap-4 rounded-3xl bg-surface p-5">
          <TileArt view="homework" className="h-20 w-20 flex-none" />
          <div className="min-w-0 flex-1 basis-60"><h2 className="text-xl font-bold">Своє завдання</h2><p>Впиши умову або додай фото. Репетитор уже знає тему уроку.</p></div>
          <Link href={data.homework.ownHref} className="inline-flex min-h-12 items-center rounded-full bg-primary px-6 font-bold text-white">Відкрити →</Link>
        </section>
        <Link href="/school" className="inline-block py-2 font-bold underline">Весь щоденник і ДЗ</Link>
      </div>}
    </ModuleBoundary></section>}
  </main>;
}
