"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { stopCurrentlyPlaying } from "@/components/shared/singleAudioPlayback";
/** The device's own Ukrainian voice: free and offline. Without one the button is not shown, never another language. */
export const ukrainian = () => typeof window === "undefined" || !("speechSynthesis" in window) ? undefined : window.speechSynthesis.getVoices().find(voice => voice.lang.toLowerCase().startsWith("uk"));
export function subscribe(changed: () => void) {
  if (!("speechSynthesis" in window)) return () => {};
  window.speechSynthesis.addEventListener("voiceschanged", changed);
  return () => window.speechSynthesis.removeEventListener("voiceschanged", changed);
}
/** Markdown marks are not read aloud. Formulas are skipped: the voice would spell their code. */
export function spokenText(text: string) { return text.replace(/\$\$?[^$]+\$\$?/g, " (формула на екрані) ").replace(/^\s*(?:#{1,6}|[-*]|>)\s+/gm, "").replace(/[*_`]/g, "").replace(/\n+/g, ". ").replace(/([.!?:])\s*\.\s/g, "$1 ").trim(); }
export function ListenButton({ text }: { text: string }) {
  const available = useSyncExternalStore(subscribe, () => !!ukrainian(), () => false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);
  if (!available) return null;
  function toggle() {
    window.speechSynthesis.cancel();
    if (playing) { setPlaying(false); return; }
    stopCurrentlyPlaying();
    const speech = new SpeechSynthesisUtterance(spokenText(text)); speech.voice = ukrainian() ?? null; speech.lang = "uk-UA";
    speech.onend = speech.onerror = () => setPlaying(false);
    setPlaying(true); window.speechSynthesis.speak(speech);
  }
  return <button type="button" aria-pressed={playing} onClick={toggle} className="min-h-12 rounded-full border border-line bg-surface px-4 font-bold">{playing ? "■ Зупинити" : "🔊 Слухати"}</button>;
}
