"use client";
import { useState } from "react";

/** Copies a ready text (a Pictory script) to the clipboard and says so. */
export function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const [state, setState] = useState<"" | "ok" | "fail">("");
  return <span className="inline-flex flex-wrap items-center gap-2">
    <button type="button" className={className} onClick={() => { void navigator.clipboard.writeText(text).then(() => setState("ok"), () => setState("fail")); }}>{label}</button>
    {state && <span role="status" className="text-xs text-p-muted">{state === "ok" ? "Скопійовано — встав у Pictory." : "Не вдалося скопіювати. Виділи текст нижче вручну."}</span>}
  </span>;
}
