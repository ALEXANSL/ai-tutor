"use client";

import { progressLabel, type UploadProgress } from "@/lib/signed-upload";

/** How much of the file has left the computer (D-196: a long upload must not look frozen). */
export function UploadBar({ progress }: { progress: UploadProgress }) {
  const pct = progress.total ? Math.floor((progress.loaded / progress.total) * 100) : 0;
  return <div className="flex flex-col gap-1">
    <div role="progressbar" aria-label="Завантаження відео" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-3 w-full max-w-md overflow-hidden rounded-full bg-p-line">
      <div className="h-full rounded-full bg-p-primary transition-[width]" style={{ width: `${pct}%` }} />
    </div>
    <p className="text-xs text-p-muted">{progressLabel(progress)}</p>
  </div>;
}
