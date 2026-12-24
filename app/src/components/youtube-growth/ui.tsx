import type { ReactNode } from "react";

const shape = "inline-flex min-h-11 items-center justify-center rounded-xl border px-4 py-2 text-center text-sm font-bold disabled:cursor-not-allowed disabled:opacity-65";
// The colors stand apart: two Tailwind classes of one property don't override each other in the order they are written.
export const button = `${shape} border-p-muted bg-p-surface text-p-text`;
export const chosenButton = `${shape} border-p-primary bg-p-primary/10 text-p-text ring-1 ring-p-primary`;
export const dangerButton = `${shape} border-p-danger bg-p-surface text-p-text`;
export const mainButton = `${shape} border-p-primary bg-p-primary text-white`;
export const field = "min-h-11 w-full min-w-0 rounded-xl border border-p-muted bg-p-surface px-3 text-[15px] font-normal text-p-text disabled:border-dashed disabled:text-p-muted";
export const card = "min-w-0 rounded-2xl border border-p-line bg-p-surface p-4";

const EDGE = { info: "border-l-p-primary", warn: "border-l-p-warn", bad: "border-l-p-danger", ok: "border-l-p-success" };
/** One reason and the one safe thing to do about it. */
export function Note({ tone = "info", title, children, action }: { tone?: keyof typeof EDGE; title: string; children: ReactNode; action?: ReactNode }) {
  return <div className={`rounded-xl border border-l-4 border-p-line bg-p-surface px-4 py-3 ${EDGE[tone]}`}>
    <h3 className="font-bold">{title}</h3><p className="mt-1 text-sm leading-relaxed">{children}</p>
    {action && <div className="mt-3 flex flex-wrap gap-3">{action}</div>}
  </div>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1 text-[13px] font-bold">{label}{children}</label>;
}
