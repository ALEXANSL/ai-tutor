"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createMotion, trackSpeech } from "./speechMotion";
import { playOnline } from "./onlineVoice";
import { spokenText, subscribe, ukrainian } from "@/components/homework/ListenButton";
import { stopCurrentlyPlaying } from "@/components/shared/singleAudioPlayback";

/** The browser's own dictation (free). Not in the TypeScript DOM library yet. */
interface Dictation extends EventTarget {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; abort(): void; stop(): void;
}
type DictationClass = new () => Dictation;
const dictation = () => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: DictationClass; webkitSpeechRecognition?: DictationClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const never = () => () => {};

export function voiceProblem(error: string): string | null {
  if (error === "aborted") return null;
  if (error === "not-allowed" || error === "service-not-allowed") return "Немає доступу до мікрофона. Дозволь його для цього сайту в налаштуваннях браузера.";
  if (error === "no-speech") return "Нічого не почув. Натисни мікрофон і спробуй ще раз.";
  if (error === "audio-capture") return "Мікрофон не знайдено.";
  if (error === "language-not-supported") return "Цей браузер не розпізнає українську. Скористайся мікрофоном на клавіатурі.";
  return "Диктування перервалося. Спробуй ще раз або напиши.";
}

// The command panel and chat share the same microphone and speaker.
let microphone: Dictation | null = null;

/** Dictation into the draft. One phrase per tap: phones repeat words in endless dictation. */
export function useDictation(onText: (text: string) => void) {
  const available = useSyncExternalStore(never, () => Boolean(dictation()), () => false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const active = useRef<Dictation | null>(null);
  const deliver = useRef(onText);
  useEffect(() => { deliver.current = onText; }, [onText]);
  useEffect(() => () => {
    const it = active.current;
    active.current = null;
    if (microphone === it) microphone = null;
    it?.abort();
  }, []);

  const cancel = useCallback(() => {
    const it = active.current;
    if (!it) return;
    active.current = null;
    if (microphone === it) microphone = null;
    setListening(false);
    setHeard("");
    it.abort();
  }, []);
  function listen(complete?: (words: string, silent?: boolean) => void) {
    let words = "";
    let release: ReturnType<typeof setTimeout> | undefined;
    let silent = false;
    let failed = false;
    if (active.current) { active.current.stop(); return; }
    const Recognition = dictation();
    if (!Recognition) { complete?.(""); return; }
    if (microphone) { setProblem("Спершу зупини диктування в іншому вікні."); complete?.(""); return; }
    silence();
    stopCurrentlyPlaying();
    const it = new Recognition();
    it.lang = "uk-UA"; it.interimResults = true; it.continuous = false;
    it.onresult = e => {
      if (active.current !== it) return;
      let partial = "", final = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        if (r.isFinal) final += r[0].transcript; else partial += r[0].transcript;
      }
      setHeard(partial);
      if (complete) {
        words += final;
        clearTimeout(release);
        // Some engines keep the mic open well after a final result.
        // Never release on interim speech or while a partial fragment remains.
        if (words.trim() && !partial.trim()) release = setTimeout(() => {
          if (active.current !== it || failed) return;
          try { it.stop(); } catch { /* already ending */ }
        }, 180);
      }
      else if (final.trim()) deliver.current(final.trim());
    };
    it.onerror = e => {
      failed = true;
      silent = e.error === "no-speech";
      if (active.current === it) setProblem(voiceProblem(e.error));
    };
    it.onend = () => {
      clearTimeout(release);
      if (active.current !== it) return;
      active.current = microphone = null;
      setListening(false);
      setHeard("");
      if (silent || (!failed && !words.trim())) complete?.("", true);
      else complete?.(failed ? "" : words.trim());
    };
    setProblem(null);
    active.current = microphone = it;
    setListening(true);
    try { it.start(); } catch {
      failed = true;
      it.onend();
      setProblem(voiceProblem(""));
    }
  }
  return { available, listening, heard, problem, toggle: () => listen(), listen, cancel };
}

// Starting dictation also clears the face on devices that omit cancellation events.
let activeTrack: { dispose(): void } | null = null;
function silence() {
  activeTrack?.dispose();
  activeTrack = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

/** Sentence by sentence: Chrome cuts off one long utterance. */
export function phrases(text: string) {
  return (spokenText(text).match(/[^.!?…]+[.!?…]*\s*/g) ?? []).map(x => x.trim()).filter(x => /[\p{L}\p{N}]/u.test(x));
}

/** Time to read a reply that the device cannot say aloud. */
export const readingPause = (text: string) => Math.min(5000, 900 + spokenText(text).length * 40);

/** Reading aloud with the device's own Ukrainian voice (free). */
export function useSpeech() {
  const available = useSyncExternalStore(subscribe, () => Boolean(ukrainian()), () => false);
  const [speaking, setSpeaking] = useState(false);
  const [motion] = useState(createMotion);
  const owned = useRef<{ dispose(): void } | null>(null);
  const stop = useCallback(() => {
    if (owned.current && activeTrack === owned.current) silence();
    owned.current = null;
  }, []);
  useEffect(() => stop, [stop]);
  const say = useCallback((text: string, done?: (ok: boolean) => void) => {
    // A delayed chat response must never be transcribed as a command.
    if (microphone) { done?.(false); return; }
    const voice = ukrainian();
    const list = phrases(text);
    silence();
    if (!voice || !list.length) { done?.(false); return; }
    let failed = false;
    stopCurrentlyPlaying();
    const track = trackSpeech(motion, setSpeaking, () => {
      if (activeTrack === track) activeTrack = null;
      if (owned.current === track) owned.current = null;
      done?.(!failed);
    });
    activeTrack = owned.current = track;
    try {
      for (const [index, phrase] of list.entries()) {
        const u = new SpeechSynthesisUtterance(phrase);
        u.voice = voice; u.lang = "uk-UA";
        track.bind(u, index === list.length - 1);
        const error = u.onerror;
        u.onerror = e => { failed = true; error?.call(u, e); };
        window.speechSynthesis.speak(u);
      }
    } catch {
      // Text stays available if the browser refuses synthesis.
      stop();
      done?.(false);
    }
  }, [motion, stop]);
  /** The paid online voice, for a device without a Ukrainian one. `done(false)` means nothing more will be heard. */
  const sayOnline = useCallback((text: string, done?: (ok: boolean) => void) => {
    const list = phrases(text);
    if (microphone || !list.length) { done?.(false); return; }
    silence();
    stopCurrentlyPlaying();
    const track = playOnline(list, motion, setSpeaking, ok => {
      if (activeTrack === track) activeTrack = null;
      if (owned.current === track) owned.current = null;
      done?.(ok);
    });
    activeTrack = owned.current = track;
  }, [motion]);
  return { available, speaking, say, sayOnline, stop, motion };
}
