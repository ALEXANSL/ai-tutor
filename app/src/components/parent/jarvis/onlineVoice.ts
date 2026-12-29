import { ONLINE_VOICE_CHARS } from "@/lib/mia-stream";
import type { SpeechMotion } from "./speechMotion";

/** The first sentence goes alone so that the voice starts at once; the rest is grouped into few requests. */
export function voiceParts(list: string[]) {
  const parts: string[] = [];
  for (const phrase of list) {
    for (let rest = phrase; rest;) {
      const cut = rest.length > ONLINE_VOICE_CHARS ? rest.lastIndexOf(" ", ONLINE_VOICE_CHARS) : rest.length;
      const piece = rest.slice(0, cut > 0 ? cut : ONLINE_VOICE_CHARS);
      const last = parts.at(-1);
      if (parts.length > 1 && last && last.length + piece.length < ONLINE_VOICE_CHARS) parts[parts.length - 1] = last + " " + piece;
      else parts.push(piece);
      rest = rest.slice(piece.length).trim();
    }
  }
  return parts;
}

// Greetings and other short fixed lines repeat: asking for them again would only cost characters.
const kept = new Map<string, Blob>();
async function sound(text: string, signal: AbortSignal): Promise<Blob> {
  const known = kept.get(text);
  if (known) return known;
  const response = await fetch("/api/parent/mia/speech", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal, body: JSON.stringify({ consent: true, text }),
  });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/")) throw new Error("No online voice");
  const blob = await response.blob();
  if (text.length < 80) {
    if (kept.size > 30) kept.delete(kept.keys().next().value!);
    kept.set(text, blob);
  }
  return blob;
}

function play(blob: Blob, text: string, motion: SpeechMotion, speaking: (on: boolean) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    const finish = (end: () => void) => {
      audio.onplaying = audio.onended = audio.onerror = null;
      signal.removeEventListener("abort", aborted);
      audio.pause();
      URL.revokeObjectURL(url);
      motion.reset();
      end();
    };
    const aborted = () => finish(() => reject(new Error("Stopped")));
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) { aborted(); return; }
    audio.onplaying = () => { speaking(true); motion.follow(text, 0); };
    audio.onended = () => finish(resolve);
    audio.onerror = () => finish(() => reject(new Error("Playback failed")));
    audio.play().catch((error: unknown) => { if (audio.onended) finish(() => reject(error as Error)); });
  });
}

/** Same contract as the device voice: `dispose` stops it silently, `drained` fires once when it ends by itself. */
export function playOnline(list: string[], motion: SpeechMotion, speaking: (on: boolean) => void, drained: (ok: boolean) => void) {
  const controller = new AbortController();
  const { signal } = controller;
  const parts = voiceParts(list);
  void (async () => {
    let ok = true;
    try {
      let next: Promise<Blob> | undefined = sound(parts[0]!, signal);
      for (const [index, part] of parts.entries()) {
        const blob = await next!;
        const following = parts[index + 1];
        next = following === undefined ? undefined : sound(following, signal);
        next?.catch(() => {});
        await play(blob, part, motion, speaking, signal);
      }
    } catch { ok = false; }
    if (signal.aborted) return;
    controller.abort();
    speaking(false);
    drained(ok);
  })();
  return {
    dispose() {
      if (signal.aborted) return;
      controller.abort();
      motion.reset();
      speaking(false);
    },
  };
}
