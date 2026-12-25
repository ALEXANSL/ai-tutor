"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const TRIED = "new-version-tried";
/** Pages that only show things. A lesson, a game round or a talk is never interrupted. */
const CALM = /^\/(parent(\/.*)?|today|school|videos|library|subject\/[^/]+)$/;
const busy = () => [...document.querySelectorAll("textarea")].some(field => field.value.trim())
  || [...document.querySelectorAll<HTMLMediaElement>("audio, video")].some(media => !media.paused && !media.ended);

/**
 * An installed app can stay open for days, and the host keeps serving it the release it was opened with. So a finished
 * change looked as if it had never been released (2026-12-25). On opening a calm page, or coming back to it, the app asks
 * which release is live and reloads once, unless something has been entered or is playing.
 */
export function NewVersion({ loaded }: { loaded: string | null }) {
  const pathname = usePathname();
  // The release of the document itself: later renders must not change it.
  const own = useRef(loaded);
  useEffect(() => {
    if (!own.current || !CALM.test(pathname)) return;
    let touched = false, left = false;
    const touch = () => { touched = true; };
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const live = await fetch("/api/version", { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<{ deployment?: string | null }> : null).catch(() => null);
      const next = live?.deployment;
      if (!next || next === own.current || left || touched || busy()) return;
      try {
        // Once for each release: a reload that brings the old one back must not repeat.
        if (sessionStorage.getItem(TRIED) === next) return;
        sessionStorage.setItem(TRIED, next);
      } catch { return; }
      window.location.reload();
    };
    document.addEventListener("input", touch, true);
    document.addEventListener("change", touch, true);
    document.addEventListener("visibilitychange", check);
    void check();
    return () => {
      left = true;
      document.removeEventListener("input", touch, true);
      document.removeEventListener("change", touch, true);
      document.removeEventListener("visibilitychange", check);
    };
  }, [pathname]);
  return null;
}
