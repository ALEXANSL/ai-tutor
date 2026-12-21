"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { isCurrentlyPlaying, stopCurrentlyPlaying } from "./singleAudioPlayback";

/** Every page media element that has started playing in this tab, kept even after React removes
 * it from the page: a removed element can go on sounding and no page query finds it any more. */
const started = new Set<HTMLMediaElement>();

/**
 * Alex 2026-12-21 («звук накладується 2 рази, один голосніше, інший тихіше відразу повторює»):
 * only one sound plays at a time. Whenever any <audio>/<video> starts, every other one (on the
 * page or already removed from it) is paused, and TTS narration is stopped.
 */
export function onlyThisPlays(event: Event) {
  const media = event.target;
  if (!(media instanceof HTMLMediaElement)) return;
  // A narration player that registered this very element is the one starting: leave it alone.
  if (!isCurrentlyPlaying(media as HTMLAudioElement)) stopCurrentlyPlaying();
  for (const other of started) {
    if (other === media) continue;
    try { other.pause(); } catch { /* a removed element may have lost its media backend */ }
    if (!other.isConnected) started.delete(other);
  }
  document.querySelectorAll<HTMLMediaElement>("audio, video").forEach(other => { if (other !== media) other.pause(); });
  started.add(media);
}

function stopPageAudio() {
  window.dispatchEvent(new Event("lesson-navigation"));
  stopCurrentlyPlaying();
  // Native lesson <audio> players are not detached Audio objects, but must
  // obey the same route-change rule.
  document.querySelectorAll<HTMLMediaElement>("audio, video").forEach((media) => media.pause());
  for (const media of started) { try { media.pause(); } catch { /* detached */ } if (!media.isConnected) started.delete(media); }
}

/** Stop at navigation intent, not only after Next has finished loading a route. */
export function AudioNavigationBoundary() {
  const pathname = usePathname();
  // Media "play" does not bubble, but a capturing listener on the document still sees it.
  useEffect(() => {
    document.addEventListener("play", onlyThisPlays, true);
    return () => document.removeEventListener("play", onlyThisPlays, true);
  }, []);
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      const next = new URL(link.href, window.location.href);
      if (next.origin === window.location.origin && (next.pathname !== window.location.pathname || next.search !== window.location.search)) stopPageAudio();
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", stopPageAudio);
    window.addEventListener("pagehide", stopPageAudio);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", stopPageAudio);
      window.removeEventListener("pagehide", stopPageAudio);
      stopPageAudio();
    };
  }, [pathname]);
  return null;
}
