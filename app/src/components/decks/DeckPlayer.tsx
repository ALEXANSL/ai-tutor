"use client";
import { explainDeckSlide } from "@/app/actions/deck-explain";
import { useEffect, useRef, useState } from "react";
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

export function DeckPlayer({ id, scripts, preview = false }: { id: string; scripts: string[]; preview?: boolean }) {
  const [index, setIndex] = useState(0), [drawn, setDrawn] = useState(-1), [error, setError] = useState("");
  const [explanations, setExplanations] = useState<Record<number, { text?: string; error?: string }>>({});
  const [openExplanation, setOpenExplanation] = useState<number | null>(null);
  const explaining = useRef(new Set<number>());
  const [auto, setAuto] = useState(true);
  // `full` covers both the real Fullscreen API and the in-page fallback used where
  // the API is missing (iPhone Safari): in both cases the player fills the screen.
  const [full, setFull] = useState(false);
  // Cache-buster for the narration URL: bumping it re-asks our API route for a fresh
  // signed storage link when the old one failed (e.g. it expired while the child paused).
  const [audioTry, setAudioTry] = useState(0);
  const viewer = useRef<HTMLElement>(null);
  const audio = useRef<HTMLAudioElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const continuePlaying = useRef(false), resumeAt = useRef(0), loadedOk = useRef(false);
  // Each slide has its own <audio> element (keyed by slide), which starts at full volume:
  // apply the chosen volume to every new element as soon as it mounts.
  const sound = useRef<Sound | null | undefined>(undefined);
  const attachAudio = (el: HTMLAudioElement | null) => {
    audio.current = el;
    if (!el) return;
    if (sound.current === undefined) sound.current = savedSound();
    if (sound.current) { el.volume = sound.current.volume; el.muted = sound.current.muted; }
  };
  function onVolumeChange() {
    const el = audio.current;
    if (!el) return;
    sound.current = { volume: el.volume, muted: el.muted };
    try { localStorage.setItem(SOUND_KEY, JSON.stringify(sound.current)); } catch { /* private mode: keep it for this visit */ }
  }
  // D-147: a short breath between slides, so a sentence does not seem cut off by the next slide.
  const nextTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (nextTimer.current) clearTimeout(nextTimer.current); }, []);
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
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [full]);
  useEffect(() => {
    let active = true;
    const surface = canvas.current!;
    setError(""); setDrawn(-1);
    loadPdfDocument(base + suffix, base + "slides.pdf" + suffix)
      .then(async doc => {
        if (!active) return;
        const width = surface.parentElement?.clientWidth ?? surface.clientWidth;
        await renderPdfPage({ doc, pageNum: index + 1, canvas: surface, maxRenderWidth: Math.max(1100, width * (window.devicePixelRatio || 1)), refs: { renderTaskRef, prevPageRef } });
        if (active) setDrawn(index);
      }).catch(e => { if (active && !isRenderCancelledError(e)) setError("Не вдалося показати слайд. Онови сторінку."); });
    return () => { active = false; renderTaskRef.current?.cancel(); };
  }, [index, base, suffix, full]);
  useEffect(() => {
    if (drawn !== index || !continuePlaying.current) return;
    continuePlaying.current = false;
    void audio.current?.play().catch(() => setError("Натисни відтворення, щоб продовжити слухати."));
  }, [drawn, index]);
  function go(n: number, play = audio.current?.paused === false) {
    if (nextTimer.current) { clearTimeout(nextTimer.current); nextTimer.current = null; }
    setOpenExplanation(null);
    audio.current?.pause(); continuePlaying.current = play; resumeAt.current = 0; loadedOk.current = false; setAudioTry(0); setIndex(n);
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
      resumeAt.current = el?.currentTime ?? 0;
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
  // In fullscreen this sits in the top bar so the slide gets the most height (phones in landscape).
  const autoToggle = <div className="shrink-0"><label><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> Автоперехід після озвучення</label></div>;
  const button = (full ? "min-h-10 px-3" : "min-h-12 px-4") + " rounded-xl border border-current disabled:opacity-40";
  return <section ref={viewer} data-full={full || undefined} className={full ? "fixed inset-0 z-50 flex h-dvh w-screen flex-col gap-2 bg-black p-2 text-white sm:gap-3 sm:p-3" : "flex flex-col gap-3 bg-surface p-3"} aria-label="Презентація з озвученням">
    <nav aria-label="Переходи між слайдами" className="flex shrink-0 flex-wrap items-center gap-2"><button className={button} disabled={!index} onClick={() => go(index - 1)}>← Назад</button><label>Слайд <select className={button + " bg-transparent"} value={index} onChange={e => go(Number(e.target.value))}>{scripts.map((_, i) => <option key={i} value={i} className="text-black">{i + 1} із {scripts.length}</option>)}</select></label><button className={button} disabled={index + 1 >= scripts.length} onClick={() => go(index + 1)}>Далі →</button>
    <button type="button" className={button} onClick={() => void explain()}>Пояснити</button>
    <button className={button} aria-label={full ? "Вийти з повного екрана" : undefined} onClick={() => void toggleFull()}>{full ? "✕ Вийти" : "Повний екран"}</button>{full && autoToggle}</nav>
    <div className={(full ? "min-h-0 flex-1" : "h-[clamp(12rem,56dvh,40rem)]") + " relative overflow-hidden rounded-xl bg-black"}><canvas key={`slide-${index}`} ref={canvas} aria-label={`Слайд ${index + 1}`} className="absolute inset-0 block h-full w-full object-contain" /></div>
    {openExplanation === index && <aside className="max-h-[30dvh] shrink-0 space-y-2 overflow-auto rounded-xl border border-current p-3" aria-label="Пояснення до слайда">
      <div className="flex items-center justify-between gap-2"><strong>Пояснення до слайда {index + 1}</strong><button type="button" className="min-h-10 underline" onClick={() => setOpenExplanation(null)}>Закрити</button></div>
      <p role="status" className="whitespace-pre-line">{explanations[index]?.text ?? explanations[index]?.error ?? "Готуємо пояснення…"}</p>
    </aside>}
    {error && <p role="alert" className="shrink-0">{error}</p>}
    <audio key={`voice-${index}`} ref={attachAudio} onVolumeChange={onVolumeChange} controls preload="metadata" className="w-full shrink-0" aria-label="Голос лектора" src={audioSrc} onError={onAudioError} onLoadedMetadata={onAudioReady} onEnded={() => { if (auto && index + 1 < scripts.length) nextTimer.current = setTimeout(() => go(index + 1, true), SLIDE_BREATH_MS); }} />
    {!full && autoToggle}
    {!full && <details><summary className="cursor-pointer py-3 font-bold">Текст пояснення</summary><p className="whitespace-pre-line">{scripts[index]}</p></details>}
  </section>;
}
