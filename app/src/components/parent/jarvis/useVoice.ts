"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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

/** Dictation into the draft. One phrase per tap: phones repeat words in endless dictation. */
export function useDictation(onText: (text: string) => void) {
  const available = useSyncExternalStore(never, () => Boolean(dictation()), () => false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const active = useRef<Dictation | null>(null);
  const deliver = useRef(onText);
  useEffect(() => { deliver.current = onText; }, [onText]);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);

  const toggle = () => {
    if (active.current) { active.current.stop(); return; }
    const Recognition = dictation();
    if (!Recognition) return;
    silence();
    stopCurrentlyPlaying();
    const it = new Recognition();
    it.lang = "uk-UA"; it.interimResults = true; it.continuous = false;
    it.onresult = e => {
      let partial = "", final = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        if (r.isFinal) final += r[0].transcript; else partial += r[0].transcript;
      }
      setHeard(partial);
      if (final.trim()) deliver.current(final.trim());
    };
    it.onerror = e => setProblem(voiceProblem(e.error));
    it.onend = () => { if (active.current === it) active.current = null; setListening(false); setHeard(""); };
    setProblem(null);
    try { it.start(); active.current = it; setListening(true); } catch { setProblem(voiceProblem("")); }
  };
  return { available, listening, heard, problem, toggle };
}

function silence() { if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); }

/** Sentence by sentence: Chrome cuts off one long utterance. */
export function phrases(text: string) {
  return (spokenText(text).match(/[^.!?…]+[.!?…]*\s*/g) ?? []).map(x => x.trim()).filter(x => /[\p{L}\p{N}]/u.test(x));
}

/** Reading aloud with the device's own Ukrainian voice (free). */
export function useSpeech() {
  const available = useSyncExternalStore(subscribe, () => Boolean(ukrainian()), () => false);
  const [speaking, setSpeaking] = useState(false);
  const turn = useRef(0);
  useEffect(() => () => { turn.current++; silence(); }, []);
  const stop = useCallback(() => { turn.current++; silence(); setSpeaking(false); }, []);
  const say = useCallback((text: string) => {
    const voice = ukrainian();
    const list = phrases(text);
    turn.current++;
    silence();
    if (!voice || !list.length) { setSpeaking(false); return; }
    stopCurrentlyPlaying();
    const mine = turn.current;
    list.forEach((phrase, i) => {
      const u = new SpeechSynthesisUtterance(phrase);
      u.voice = voice; u.lang = "uk-UA";
      u.onerror = () => { if (turn.current === mine) setSpeaking(false); };
      if (i === list.length - 1) u.onend = () => { if (turn.current === mine) setSpeaking(false); };
      window.speechSynthesis.speak(u);
    });
    setSpeaking(true);
  }, []);
  return { available, speaking, say, stop };
}
