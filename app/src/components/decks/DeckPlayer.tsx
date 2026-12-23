"use client";
import { explainDeckSlide } from "@/app/actions/deck-explain";
import { useEffect, useRef, useState } from "react";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { loadPdfDocument, renderPdfPage, isRenderCancelledError, type PdfRenderTaskLike, type PdfPageProxyLike } from "@/components/child/pdfEngine";

const AUDIO_ERROR = "Не вдалося завантажити озвучення.";
const SOUND_KEY = "deck-player-sound";
type Sound = { volume: number; muted: boolean };

/** Alex 2026-12-03: the volume the listener chose stays for every next slide (and next visit). */
function savedSound(): Sound | null {
  try {
    const s = JSON.parse(localStorage.getItem(SOUND_KEY) ?? "null") as Sound | null;
    return s && typeof s.volume === "number" && s.volume >= 0 && s.volume <= 1 ? { volume: s.volume, muted: !!s.muted } : null;
  } catch { return null; }
}
export const SLIDE_BREATH_MS = 700;

/** While a slide plays, what was heard is reported at least this often. */
export const REPORT_SECONDS = 10;
/** Played without a jump. `started`: she did it herself (play, another slide, a jump), it is not the automatic advance; equal ends only move the position. */
export interface HeardStretch { slide: number; fromMs: number; toMs: number; rate: number; started?: boolean }

/** `start`: the slide to open first; `onSlide`: every slide shown; `onFinished`: the last slide was heard to the end;
 * `startMs`: where in the first slide's narration to continue; `onPlayback`: what was really played. */
export function DeckPlayer({ id, scripts, preview = false, version, start = 0, startMs = 0, onSlide, onFinished, onPlayback }: { id: string; scripts: string[]; preview?: boolean; version?: number; start?: number; onSlide?: (index: number) => void; onFinished?: () => void; startMs?: number; onPlayback?: (heard: HeardStretch) => void }) {
  const [index, setIndex] = useState(start), [drawn, setDrawn] = useState(-1), [error, setError] = useState("");
  const [explanations, setExplanations] = useState<Record<number, { text?: string; error?: string }>>({});
  const [openExplanation, setOpenExplanation] = useState<number | null>(null);
  const explaining = useRef(new Set<number>());
  const [auto, setAuto] = useState(true);
  const [playing, setPlaying] = useState(false), [time, setTime] = useState(0), [dur, setDur] = useState(0);
  const [vol, setVol] = useState(1), [muted, setMuted] = useState(false);
  // `full` covers both the real Fullscreen API and the in-page fallback used where
  // the API is missing (iPhone Safari): in both cases the player fills the screen.
  const [full, setFull] = useState(false);
  // Cache-buster for the narration URL: bumping it re-asks our API route for a fresh
  // signed storage link when the old one failed (e.g. it expired while the child paused).
  const [audioTry, setAudioTry] = useState(0);
  const viewer = useRef<HTMLElement>(null);
  const audio = useRef<HTMLAudioElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const continuePlaying = useRef(false), resumeAt = useRef(startMs / 1000), loadedOk = useRef(false);
  // Each slide has its own <audio> element (keyed by slide), which starts at full volume:
  // apply the chosen volume to every new element as soon as it mounts.
  const sound = useRef<Sound | null | undefined>(undefined);
  const attachAudio = (el: HTMLAudioElement | null) => {
    audio.current = el;
    if (!el) return;
    if (sound.current === undefined) sound.current = savedSound();
    if (sound.current) { el.volume = sound.current.volume; el.muted = sound.current.muted; }
  };
  // The custom volume controls follow the element: applying the saved sound above fires
  // "volumechange", which onVolumeChange mirrors into vol/muted.
  function onVolumeChange() {
    const el = audio.current;
    if (!el) return;
    sound.current = { volume: el.volume, muted: el.muted };
    setVol(el.volume); setMuted(el.muted);
    try { localStorage.setItem(SOUND_KEY, JSON.stringify(sound.current)); } catch { /* private mode: keep it for this visit */ }
  }
  // D-147: a short breath between slides, so a sentence does not seem cut off by the next slide.
  const slideShown = useRef(onSlide);
  useEffect(() => { slideShown.current = onSlide; }, [onSlide]);
  useEffect(() => { slideShown.current?.(index); }, [index]);
  const heardReport = useRef(onPlayback);
  useEffect(() => { heardReport.current = onPlayback; }, [onPlayback]);
  // The stretch being played now; `last` is the newest time before a jump.
  const heard = useRef<{ slide: number; from: number; last: number } | null>(null), sought = useRef(false), pressed = useRef(false);
  const place = (slide: number, at: number, started = false) => heardReport.current?.({ slide, fromMs: at * 1000, toMs: at * 1000, rate: 1, ...(started ? { started } : {}) });
  /** Reports the current stretch; `again` keeps listening from the same moment. */
  function flush(el: HTMLAudioElement | null, again = false) {
    const part = heard.current;
    if (!part || !el) return;
    const to = el.seeking || el.error ? part.last : el.currentTime;
    heard.current = again ? { slide: part.slide, from: to, last: to } : null;
    if (to > part.from) heardReport.current?.({ slide: part.slide, fromMs: part.from * 1000, toMs: to * 1000, rate: el.playbackRate });
  }
  useEffect(() => {
    // The page may be closed next, and a hidden page gets no later chance.
    const leave = () => { if (document.visibilityState === "hidden") flush(audio.current, true); };
    document.addEventListener("visibilitychange", leave);
    return () => document.removeEventListener("visibilitychange", leave);
  }, []);
  const nextTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (nextTimer.current) clearTimeout(nextTimer.current); }, []);
  // Alex 2026-12-21 (voice heard twice): a slide's <audio> that React removes (next slide, leaving
  // the page) is silenced and unloaded, so it can never keep sounding or start late in the background.
  useEffect(() => {
    const el = audio.current;
    // Only an element React really took off the page (StrictMode re-runs effects on a mounted one).
    return () => { if (el && !el.isConnected) { flush(el); el.pause(); el.removeAttribute("src"); el.load(); } };
  }, [index]);
  const renderTaskRef = useRef<PdfRenderTaskLike | null>(null), prevPageRef = useRef<PdfPageProxyLike | null>(null);
  const base = `/api/presentations/${id}/`, suffix = preview ? "?preview=1" : "";
  const audioSrc = base + (index + 1) + ".mp3" + (audioTry ? `?try=${audioTry}${preview ? "&preview=1" : ""}` : suffix);
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === viewer.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  useEffect(() => {
    if (!full || document.fullscreenElement) return;
    // Taken before the page around the player sees it: this Escape only leaves the full screen.
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setFull(false); } };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [full]);
  useEffect(() => {
    let active = true;
    const surface = canvas.current!;
    setError(""); setDrawn(-1);
    // Alex 2026-12-18: redrawn slides must show at once, so the cached document is keyed by the deck's revision.
    const pdfQuery = version === undefined ? suffix : `${suffix ? suffix + "&" : "?"}v=${version}`;
    loadPdfDocument(base + pdfQuery, base + "slides.pdf" + pdfQuery)
      .then(async doc => {
        if (!active) return;
        const width = surface.parentElement?.clientWidth ?? surface.clientWidth;
        await renderPdfPage({ doc, pageNum: index + 1, canvas: surface, maxRenderWidth: Math.max(1100, width * (window.devicePixelRatio || 1)), refs: { renderTaskRef, prevPageRef } });
        if (active) setDrawn(index);
      }).catch(e => { if (active && !isRenderCancelledError(e)) setError("Не вдалося показати слайд. Онови сторінку."); });
    return () => { active = false; renderTaskRef.current?.cancel(); };
  }, [index, base, suffix, full, version]);
  useEffect(() => {
    if (drawn !== index || !continuePlaying.current) return;
    continuePlaying.current = false;
    void audio.current?.play().catch(() => setError("Натисни відтворення, щоб продовжити слухати."));
  }, [drawn, index]);
  function go(n: number, play = audio.current?.paused === false, automatic = false) {
    if (nextTimer.current) { clearTimeout(nextTimer.current); nextTimer.current = null; }
    setOpenExplanation(null);
    flush(audio.current); place(n, 0, !automatic);
    audio.current?.pause(); continuePlaying.current = play; resumeAt.current = 0; loadedOk.current = false; setAudioTry(0); setTime(0); setDur(0); setPlaying(false); setIndex(n);
  }
  async function explain() {
    if (nextTimer.current) { clearTimeout(nextTimer.current); nextTimer.current = null; }
    continuePlaying.current = false;
    audio.current?.pause();
    setAuto(false);
    setOpenExplanation(index);
    if (explaining.current.has(index) || explanations[index]?.text) return;
    explaining.current.add(index);
    setExplanations(current => ({ ...current, [index]: {} }));
    try {
      const answer = await explainDeckSlide(id, index, preview);
      setExplanations(current => ({ ...current, [index]: { text: answer.explanation, error: answer.error } }));
    } catch {
      setExplanations(current => ({ ...current, [index]: { error: "Не вдалося пояснити слайд. Спробуй ще раз." } }));
    } finally {
      explaining.current.delete(index);
    }
  }
  async function toggleFull() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (full) setFull(false);
      else if (document.fullscreenEnabled && viewer.current?.requestFullscreen) await viewer.current.requestFullscreen();
      else setFull(true);
    } catch { setFull(f => !f); }
  }
  function onAudioError() {
    const el = audio.current;
    // Silent retry with a fresh link, keeping the listening position. Only after the
    // previous link had worked (or on the first failure), so a truly missing file
    // cannot loop forever.
    if (audioTry === 0 || loadedOk.current) {
      loadedOk.current = false;
      flush(el);
      resumeAt.current = el?.currentTime || resumeAt.current;
      continuePlaying.current = continuePlaying.current || (!!el && !el.paused);
      setAudioTry(t => t + 1);
      return;
    }
    setError(AUDIO_ERROR);
  }
  function onAudioReady() {
    loadedOk.current = true;
    setError(e => (e === AUDIO_ERROR ? "" : e));
    const el = audio.current;
    if (el && resumeAt.current) { el.currentTime = resumeAt.current; resumeAt.current = 0; }
    if (el && continuePlaying.current && drawn === index) { continuePlaying.current = false; void el.play().catch(() => {}); }
  }
  // Brand book v1 (2026-12-03): a child-friendly player instead of the browser's own
  // controls — big round play button with Вогник, slide dots, a styled switch.
  const fmt = (t: number) => Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : "0:00";
  function togglePlay() {
    const el = audio.current;
    if (!el) return;
    if (el.paused) { pressed.current = true; void el.play().catch(() => { pressed.current = false; setError("Натисни відтворення, щоб продовжити слухати."); }); }
    else el.pause();
  }
  function setVolume(v: number) {
    const el = audio.current;
    if (!el) return;
    el.volume = v; el.muted = v === 0;
  }
  function toggleMute() { const el = audio.current; if (el) el.muted = !el.muted; }
  const autoToggle = <label className="inline-flex shrink-0 cursor-pointer items-center gap-2.5 font-bold">
    <input type="checkbox" className="peer sr-only" checked={auto} onChange={e => setAuto(e.target.checked)} />
    <span aria-hidden="true" className="relative h-7 w-12 rounded-full bg-current/25 transition-colors peer-checked:bg-secondary peer-focus-visible:outline-3 peer-focus-visible:outline-focus after:absolute after:top-1 after:left-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
    Автоперехід після озвучення
  </label>;
  const button = (full ? "min-h-11 px-4" : "min-h-12 px-5") + " inline-flex items-center gap-2 rounded-full border-2 border-current/30 font-bold transition active:scale-95 disabled:opacity-35";
  const primary = (full ? "min-h-11 px-5" : "min-h-12 px-6") + " inline-flex items-center gap-2 rounded-full bg-primary font-bold text-white shadow-sm transition active:scale-95 disabled:opacity-35";
  const progress = dur ? Math.min(100, (time / dur) * 100) : 0;
  return <section ref={viewer} data-full={full || undefined} className={full ? "fixed inset-0 z-50 flex h-dvh w-screen flex-col gap-2 bg-black p-2 text-white sm:gap-3 sm:p-3" : "flex flex-col gap-3 rounded-3xl bg-surface p-3 sm:p-4"} aria-label="Презентація з озвученням">
    <nav aria-label="Переходи між слайдами" className="flex shrink-0 flex-wrap items-center gap-2">
      <button className={button} disabled={!index} onClick={() => go(index - 1)}>← Назад</button>
      <button className={primary} disabled={index + 1 >= scripts.length} onClick={() => go(index + 1)}>Далі →</button>
      <span className="grow" />
      <button type="button" className={button} onClick={() => void explain()}>Пояснити</button>
      <button className={button} aria-label={full ? "Вийти з повного екрана" : undefined} onClick={() => void toggleFull()}>{full ? "✕ Вийти" : "Повний екран"}</button>{full && autoToggle}
    </nav>
    <div className={(full ? "min-h-0 flex-1" : "h-[clamp(12rem,56dvh,40rem)]") + " relative overflow-hidden rounded-2xl bg-black"}><canvas key={`slide-${index}`} ref={canvas} aria-label={`Слайд ${index + 1}`} className="absolute inset-0 block h-full w-full object-contain" />
      {/* Alex 2026-12-16: a slow network left a bare black box («чому чорний екран?»): say the slide is on its way. */}
      {drawn !== index && !error && <div role="status" className="absolute inset-0 grid place-items-center text-white"><span className="flex flex-col items-center gap-3 font-bold"><Vohnyk mood="calm" sparks={false} className="h-14 w-14 motion-safe:animate-pulse" />Завантажую слайд…</span></div>}</div>
    <div role="group" aria-label={`Слайд ${index + 1} із ${scripts.length}`} className="flex shrink-0 flex-wrap items-center justify-center gap-1.5">
      {scripts.map((_, i) => <button key={i} type="button" data-slide={i} aria-label={`Перейти до слайда ${i + 1}`} aria-current={i === index ? "step" : undefined} onClick={() => go(i)} className="grid h-8 min-w-8 place-items-center">
        <span aria-hidden="true" className={"block h-3 rounded-full transition-all " + (i === index ? "w-8 bg-primary" : i < index ? "w-3 bg-secondary" : "w-3 bg-current/25")} />
      </button>)}
      <span className="ml-2 text-sm font-bold tabular-nums opacity-70">{index + 1} / {scripts.length}</span>
    </div>
    {openExplanation === index && <aside className="max-h-[30dvh] shrink-0 space-y-2 overflow-auto rounded-2xl border-2 border-voice/40 p-3" aria-label="Пояснення до слайда">
      <div className="flex items-center justify-between gap-2"><strong>Пояснення до слайда {index + 1}</strong><button type="button" className="min-h-10 underline" onClick={() => setOpenExplanation(null)}>Закрити</button></div>
      <p role="status" className="whitespace-pre-line">{explanations[index]?.text ?? explanations[index]?.error ?? "Готуємо пояснення…"}</p>
    </aside>}
    {error && <p role="alert" className="shrink-0">{error}</p>}
    <div className={"flex shrink-0 items-center gap-3 rounded-2xl p-2 " + (full ? "bg-white/10" : "bg-surface-alt")}>
      <button type="button" onClick={togglePlay} aria-label={playing ? "Пауза" : "Слухати"} className="grid h-14 w-14 flex-none place-items-center rounded-full bg-primary text-white shadow-md transition active:scale-95">
        {playing
          ? <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.5" fill="currentColor" /><rect x="14" y="5" width="4" height="14" rx="1.5" fill="currentColor" /></svg>
          : <svg viewBox="0 0 24 24" className="ml-0.5 h-6 w-6" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="currentColor" /></svg>}
      </button>
      <Vohnyk mood={playing ? "joy" : "calm"} sparks={false} className={"h-11 w-11 flex-none " + (playing ? "motion-safe:animate-bounce" : "")} />
      <div className="min-w-0 flex-1">
        <input type="range" aria-label="Перемотати озвучення" min={0} max={dur || 0} step={0.1} value={Math.min(time, dur || 0)} onChange={e => { const el = audio.current; if (el) { sought.current = true; el.currentTime = Number(e.target.value); } }}
          className="h-2 w-full cursor-pointer appearance-none rounded-full accent-[var(--primary)]" style={{ background: `linear-gradient(to right, var(--primary) ${progress}%, color-mix(in srgb, currentColor 20%, transparent) ${progress}%)` }} />
        <div className="mt-1 flex justify-between text-xs tabular-nums opacity-70"><span>{fmt(time)}</span><span>{fmt(dur)}</span></div>
      </div>
      <button type="button" onClick={toggleMute} aria-label={muted ? "Увімкнути звук" : "Вимкнути звук"} className="grid h-11 w-11 flex-none place-items-center rounded-full">
        <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />{muted ? <path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />}</svg>
      </button>
      <input type="range" aria-label="Гучність" min={0} max={1} step={0.05} value={muted ? 0 : vol} onChange={e => setVolume(Number(e.target.value))} className="hidden w-24 accent-[var(--primary)] sm:block" />
    </div>
    <audio key={`voice-${index}`} ref={attachAudio} onVolumeChange={onVolumeChange} preload="metadata" className="hidden" aria-label="Голос лектора" src={audioSrc} onError={onAudioError} onLoadedMetadata={onAudioReady}
      onPlay={e => { setPlaying(true); const at = e.currentTarget.currentTime; heard.current = { slide: index, from: at, last: at }; place(index, at, pressed.current); pressed.current = false; }}
      onPause={e => { setPlaying(false); flush(e.currentTarget); }}
      onSeeking={e => flush(e.currentTarget)}
      onSeeked={e => { const el = e.currentTarget, at = el.currentTime; if (!el.paused) heard.current = { slide: index, from: at, last: at }; else if (sought.current) place(index, at, true); sought.current = false; }}
      onTimeUpdate={e => { const el = e.currentTarget; setTime(el.currentTime); if (!heard.current || el.seeking) return; heard.current.last = el.currentTime; if (el.currentTime - heard.current.from >= REPORT_SECONDS) flush(el, true); }} onDurationChange={e => setDur(e.currentTarget.duration || 0)}
      onEnded={e => { setPlaying(false); flush(e.currentTarget); if (index + 1 === scripts.length) onFinished?.(); else if (auto) nextTimer.current = setTimeout(() => go(index + 1, true, true), SLIDE_BREATH_MS); }} />
    {!full && autoToggle}
    {!full && <details><summary className="cursor-pointer py-3 font-bold">Текст пояснення</summary><p className="whitespace-pre-line">{scripts[index]}</p></details>}
  </section>;
}
