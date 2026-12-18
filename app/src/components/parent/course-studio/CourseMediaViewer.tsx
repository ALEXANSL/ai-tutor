"use client";

import { useEffect, useRef, useState } from "react";
import { parentInput } from "@/app/parent/ui";
import type { CourseMediaItem } from "./CourseMediaUpload";

/**
 * D-219 (Alex 2026-12-18: «вбудуй листалку-читалку в скріни, з кнопками прийняти, видалити, замінити,
 * назад, далі»): the course screenshots open in a full-screen viewer inside the page instead of a new
 * tab. Arrows, swipe and the keyboard move between them; the caption is edited right under the picture.
 */
export function CourseMediaViewer({ items, previews, index, busy, onIndex, onClose, onCaption, onAccept, onRemove, onReplace }: {
  items: CourseMediaItem[]; previews: Record<string, string>; index: number; busy: boolean;
  onIndex: (index: number) => void; onClose: () => void; onCaption: (index: number, caption: string) => void;
  onAccept: (index: number) => void; onRemove: (index: number) => void; onReplace: (index: number, file: File) => void;
}) {
  const [confirmFor, setConfirmFor] = useState<number | null>(null);
  const confirmRemove = confirmFor === index;
  const dialog = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const item = items[index];
  const count = items.length;
  const reviewed = items.filter(entry => entry.reviewed).length;
  const go = (step: number) => { if (count) { setConfirmFor(null); onIndex((index + step + count) % count); } };

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.focus();
    return () => { document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/u.test(event.target.tagName);
      if (typing) return;
      if (event.key === "ArrowLeft") { event.preventDefault(); go(-1); }
      if (event.key === "ArrowRight") { event.preventDefault(); go(1); }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  if (!item) return null;
  const src = previews[item.path];
  const button = "inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-bold disabled:opacity-50";

  return <div ref={dialog} role="dialog" aria-modal="true" aria-label={`Скріншот ${index + 1} з ${count}`} tabIndex={-1}
    className="fixed inset-0 z-[100] flex flex-col bg-black/90 text-white outline-none">
    <div className="flex items-center justify-between gap-3 px-3 py-2 sm:px-5">
      <p className="text-sm font-bold"><span aria-live="polite">Скріншот {index + 1} з {count}</span><span className="ml-3 font-normal text-white/70">Прийнято {reviewed} з {count}</span></p>
      <button type="button" onClick={onClose} aria-label="Закрити перегляд" className="flex h-11 w-11 items-center justify-center rounded-full text-2xl hover:bg-white/15">✕</button>
    </div>

    <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16"
      onTouchStart={event => { const t = event.touches[0]; swipe.current = t ? { x: t.clientX, y: t.clientY } : null; }}
      onTouchEnd={event => {
        const start = swipe.current, t = event.changedTouches[0]; swipe.current = null;
        if (!start || !t) return;
        const dx = t.clientX - start.x, dy = t.clientY - start.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
      }}>
      {src
        // eslint-disable-next-line @next/next/no-img-element -- a local blob: preview or a short-lived signed URL
        ? <img src={src} alt={item.caption || `Скріншот ${index + 1}`} draggable={false} className="max-h-full max-w-full select-none rounded-lg bg-white object-contain" />
        : <p className="text-white/70">Мініатюра ще завантажується…</p>}
      {item.reviewed && <span className="absolute left-3 top-3 rounded-full bg-p-success px-3 py-1 text-xs font-bold sm:left-20">✓ Прийнято</span>}
      {count > 1 && <>
        <button type="button" onClick={() => go(-1)} aria-label="Попередній скріншот" className="absolute left-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 sm:h-12 sm:w-12 text-3xl hover:bg-white/20 sm:left-3">‹</button>
        <button type="button" onClick={() => go(1)} aria-label="Наступний скріншот" className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 sm:h-12 sm:w-12 text-3xl hover:bg-white/20 sm:right-3">›</button>
      </>}
    </div>

    <div className="mx-auto w-full max-w-3xl space-y-2 bg-p-surface px-4 py-3 text-p-text sm:mb-4 sm:rounded-2xl">
      <label className="block text-sm font-bold">Що на скріншоті {index + 1}
        <input aria-label={`Підпис скріншота ${index + 1}`} value={item.caption} maxLength={300} onChange={event => onCaption(index, event.target.value)} placeholder="Коротко: що тут видно" className={`${parentInput} mt-1 font-normal`} />
      </label>
      {confirmRemove
        ? <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Підтвердження видалення">
          <span className="text-sm font-bold">Видалити цей скріншот?</span>
          <button type="button" onClick={() => { setConfirmFor(null); onRemove(index); }} className={`${button} bg-p-danger text-white`}>Так, видалити</button>
          <button type="button" onClick={() => setConfirmFor(null)} className={`${button} border border-p-line`}>Ні</button>
        </div>
        : <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onAccept(index)} disabled={busy || item.caption.trim().length < 3} title={item.caption.trim().length < 3 ? "Спершу підпиши скріншот" : undefined}
            className={`${button} ${item.reviewed ? "border border-p-success text-p-success" : "bg-p-success text-white"}`}>{item.reviewed ? "✓ Прийнято (скасувати)" : "✓ Прийняти"}</button>
          <button type="button" onClick={() => file.current?.click()} disabled={busy} className={`${button} border border-p-line text-p-primary`}>{busy ? "Завантажую…" : "⇄ Замінити"}</button>
          <button type="button" onClick={() => setConfirmFor(index)} disabled={busy} className={`${button} border border-p-line text-p-danger`}>Видалити</button>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true"
            onChange={event => { const picked = event.target.files?.[0]; event.target.value = ""; if (picked) onReplace(index, picked); }} />
        </div>}
      <p className="hidden text-xs text-p-muted sm:block">← → — гортати, Esc — закрити. «Прийняти» відкриває наступний скріншот.</p>
      <p className="text-xs text-p-muted sm:hidden">Гортай пальцем вліво-вправо.</p>
    </div>
  </div>;
}
