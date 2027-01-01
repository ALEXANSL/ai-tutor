"use client";

import { useEffect, useRef } from "react";
import { createPortraitMotion, type PortraitMood } from "./portraitPose";
import { drawPortrait } from "./portraitRender";
import type { Mouth } from "./speechMotion";

type Props = { mood: PortraitMood; mouth: Mouth; greet?: boolean; smile?: number };

/** Local rendering only. A static background remains underneath every canvas.
 * Neither animation startup nor any frame is on the voice playback path. */
export function PortraitMotion({ mood, mouth, greet, smile }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({ mood, mouth, greetAt: -Infinity, smileAt: -Infinity });
  useEffect(() => { state.current.mood = mood; state.current.mouth = mouth; }, [mood, mouth]);
  useEffect(() => { state.current.greetAt = greet ? performance.now() : -Infinity; }, [greet]);
  useEffect(() => { state.current.smileAt = smile ? performance.now() : -Infinity; }, [smile]);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host || !window.requestAnimationFrame || !window.matchMedia) return;
    let ctx: CanvasRenderingContext2D | null;
    try { ctx = canvas.getContext("2d"); } catch { return; }
    if (!ctx) return;
    const context = ctx;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const control = createPortraitMotion();
    const image = new Image(), interior = new Image();
    let frame: number | null = null, last = -Infinity, disposed = false;
    let loaded = false, interiorLoaded = false, near = !("IntersectionObserver" in window);
    let size = 0, failed = false;
    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
    const allowed = () => !disposed && !failed && loaded && near &&
      !document.hidden && !reduced.matches && size > 0;
    const hide = () => { delete canvas.dataset.ready; };
    const animate = (now: number) => {
      frame = null;
      if (!allowed()) return;
      // About 24 fps at most, and no more than 360 physical pixels per side.
      if (now - last >= 40) {
        last = now;
        const s = state.current;
        try {
          drawPortrait(context, size, image, interiorLoaded ? interior : null,
            control.step(now, s.mood, s.mouth, s.greetAt, s.smileAt));
          canvas.dataset.ready = "true";
        } catch {
          failed = true; hide(); return;
        }
      }
      frame = requestAnimationFrame(animate);
    };
    function sync() {
      if (!allowed()) { stop(); hide(); return; }
      if (frame === null) {
        last = -Infinity;
        control.reset(performance.now());
        frame = requestAnimationFrame(animate);
      }
    }
    function resize() {
      const next = Math.min(360, Math.round(host!.getBoundingClientRect().width *
        Math.min(2, window.devicePixelRatio || 1)));
      if (size !== next) {
        size = next;
        canvas!.width = canvas!.height = Math.max(1, size);
        hide();
      }
      sync();
    }
    function lost(event: Event) {
      event.preventDefault(); failed = true; stop(); hide();
    }
    function restored() {
      failed = false; sync();
    }
    image.onload = () => { if (!disposed) { loaded = true; sync(); } };
    image.onerror = () => { failed = true; stop(); hide(); };
    interior.onload = () => { interiorLoaded = true; };
    let assetsStarted = false;
    const load = () => {
      if (assetsStarted || reduced.matches || document.hidden || !near) return;
      assetsStarted = true;
      image.src = "/jarvis/portrait.webp";
      interior.src = "/jarvis/expressions.webp";
    };
    const visibility = () => { load(); sync(); };
    document.addEventListener("visibilitychange", visibility);
    reduced.addEventListener("change", visibility);
    canvas.addEventListener("contextlost", lost);
    canvas.addEventListener("contextrestored", restored);
    const intersection = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
      near = entries.some(entry => entry.isIntersecting);
      visibility();
    }) : null;
    intersection?.observe(host);
    const observer = "ResizeObserver" in window ? new ResizeObserver(resize) : null;
    observer?.observe(host);
    if (!observer) window.addEventListener("resize", resize);
    resize(); visibility();
    return () => {
      disposed = true; stop(); hide();
      image.onload = image.onerror = interior.onload = null;
      intersection?.disconnect(); observer?.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      reduced.removeEventListener("change", visibility);
      canvas.removeEventListener("contextlost", lost);
      canvas.removeEventListener("contextrestored", restored);
    };
  }, []);

  return <canvas ref={ref} className="ava-motion" aria-hidden="true" />;
}
