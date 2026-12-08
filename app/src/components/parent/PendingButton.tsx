"use client";
import { useFormStatus } from "react-dom";

/** A form's submit button that shows the parent the action is running (and blocks a double click). */
/** `hint={null}` for quick saves: no "keep the page open" warning where nothing long happens. */
export function PendingButton({ children, pending, className, hint = "Не закривайте сторінку, це може тривати до хвилини." }: { children: React.ReactNode; pending: string; className: string; hint?: string | null }) {
  const { pending: busy } = useFormStatus();
  return (
    <span className="flex flex-col gap-1">
      <button type="submit" disabled={busy} aria-busy={busy} className={className}>{busy ? pending : children}</button>
      {busy && hint && <span role="status" className="text-[13px] text-p-muted">{hint}</span>}
    </span>
  );
}
