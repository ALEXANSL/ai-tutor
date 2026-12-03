"use client";
import { useFormStatus } from "react-dom";

/** A form's submit button that shows the parent the action is running (and blocks a double click). */
export function PendingButton({ children, pending, className }: { children: React.ReactNode; pending: string; className: string }) {
  const { pending: busy } = useFormStatus();
  return (
    <span className="flex flex-col gap-1">
      <button type="submit" disabled={busy} aria-busy={busy} className={className}>{busy ? pending : children}</button>
      {busy && <span role="status" className="text-[13px] text-p-muted">Не закривайте сторінку, це може тривати до хвилини.</span>}
    </span>
  );
}
