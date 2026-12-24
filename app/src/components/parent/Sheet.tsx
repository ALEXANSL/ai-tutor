"use client";
import { useEffect, useId, useRef } from "react";

/** From the bottom on a phone, from the side on a wide screen. */
export const sheetClass = "mx-0 mt-auto mb-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-p-line bg-p-surface text-p-text backdrop:bg-black/60 min-[820px]:my-0 min-[820px]:mr-0 min-[820px]:ml-auto min-[820px]:h-dvh min-[820px]:max-h-none min-[820px]:w-[440px] min-[820px]:rounded-none";

export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const node = dialog.current;
    if (open && node && !node.open) node.showModal();
    if (!open && node?.open) node.close();
  }, [open]);
  return (
    <dialog ref={dialog} aria-labelledby={titleId} onClose={event => { if (event.target === event.currentTarget) onClose(); }} className={sheetClass}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      {open && <div className="p-5">
        <header className="mb-3 flex items-start justify-between gap-3">
          <h2 id={titleId} className="pt-2 text-[18px] font-bold wrap-anywhere">{title}</h2>
          <button type="button" aria-label="Закрити" onClick={() => dialog.current?.close()} className="min-h-11 min-w-11 rounded-xl border border-p-line">✕</button>
        </header>
        {children}
      </div>}
    </dialog>
  );
}
