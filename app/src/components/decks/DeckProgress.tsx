"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { DeckProgressView } from "@/lib/deck-progress";

export function DeckProgress({ progress, waiting }: { progress: DeckProgressView; waiting?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    // Speed (2026-12-08): each refresh rereads the large lesson record; 15 s and only while visible.
    const timer = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 15000);
    return () => clearInterval(timer);
  }, [router]);

  const { steps, active, detail, count } = progress;
  return <section aria-label="Перебіг підготовки" className="space-y-4 rounded-2xl border border-p-line bg-p-surface p-4 sm:p-5">
    <ol aria-label="Етапи підготовки" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {steps.map((step, index) => <li key={step} aria-current={index === active ? "step" : undefined}
        className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-sm font-bold sm:px-3 ${index === active ? "border-p-primary text-p-primary" : "border-p-line"} ${index > active ? "text-p-muted" : ""}`}>
        <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-xs ${index <= active ? "border-p-primary text-p-primary" : "border-p-line"}`}>
          {index < active ? "✓" : index + 1}
        </span>
        {index < active && <span className="sr-only">Завершено. </span>}{step}
      </li>)}
    </ol>
    <div role="status" aria-atomic="true" className="space-y-2 border-t border-p-line pt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="flex items-center gap-2 font-bold">
          <span aria-hidden="true" className={waiting ? "size-2 rounded-full border border-current" : "size-2 rounded-full bg-p-primary motion-safe:animate-pulse"} />
          {waiting ? "Очікує повторної спроби" : detail}
        </p>
        {count && <p className="sm:ml-auto text-sm tabular-nums text-p-muted">{count.label} · {count.done} із {count.total}</p>}
      </div>
      {waiting && <p className="text-sm text-p-muted">{detail}</p>}
      {count ? <progress aria-label={count.label} value={count.done} max={count.total}
        className="block h-2.5 w-full appearance-none overflow-hidden rounded-full bg-p-line [&::-webkit-progress-bar]:bg-p-line [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-p-primary [&::-moz-progress-bar]:bg-p-primary" />
        : !waiting && <div aria-hidden="true" className="h-2.5 rounded-full bg-p-primary/40 motion-safe:animate-pulse" />}
    </div>
  </section>;
}
