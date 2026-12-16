"use client";

import { useActionState } from "react";
import { saveMonthlyLimitAction } from "@/app/actions/budget-limit";
import { idleState } from "@/app/actions/state";
import { parentButton, parentInput } from "@/app/parent/ui";

/** D-206: one field to change the monthly AI limit. */
export function MonthlyLimitForm({ current }: { current: number }) {
  const [state, action, pending] = useActionState(saveMonthlyLimitAction, idleState);
  return <form action={action} className="mt-3 flex flex-wrap items-end gap-2">
    <label className="text-sm font-bold">Місячний ліміт, $
      <input name="limitUsd" type="number" inputMode="decimal" min={10} max={2000} step={1} defaultValue={current} required className={`${parentInput} mt-1 block w-32`} />
    </label>
    <button type="submit" disabled={pending} className={parentButton}>{pending ? "Зберігаю…" : "Змінити ліміт"}</button>
    {state.status !== "idle" && state.message ? <p role={state.status === "error" ? "alert" : "status"} className="basis-full text-[13px] font-bold">{state.message}</p> : null}
  </form>;
}
