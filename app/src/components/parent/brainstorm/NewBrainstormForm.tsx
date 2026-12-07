"use client";

import { useActionState } from "react";
import { createBrainstormAction, type CreateState } from "@/app/actions/brainstorm";
import { parentButton, parentInput } from "@/app/parent/ui";
import { DEFAULT_ROUNDS, MAX_ROUNDS_PER_CYCLE } from "@/lib/brainstorm";

const idle: CreateState = { status: "idle" };

export function NewBrainstormForm({ fromId }: { fromId?: string }) {
  const [state, action, pending] = useActionState(createBrainstormAction, idle);
  return (
    <form action={action} className="space-y-3">
      {fromId ? <input type="hidden" name="from" value={fromId} /> : null}
      <label className="block text-sm font-bold">
        Питання або ідея
        <textarea
          name="question"
          required
          rows={4}
          autoFocus
          maxLength={8000}
          placeholder="Наприклад: як зробити уроки історії цікавішими для дитини 11 років?"
          className={`${parentInput} mt-1 block min-h-28 py-2`}
        />
      </label>
      <label className="block text-sm font-bold">
        Раундів до паузи
        <input name="rounds" type="number" min={1} max={MAX_ROUNDS_PER_CYCLE} defaultValue={DEFAULT_ROUNDS} className={`${parentInput} mt-1 block max-w-32`} />
      </label>
      <button type="submit" disabled={pending} className={parentButton}>{pending ? "Створюю…" : "Почати обговорення"}</button>
      {state.status === "error" && state.message ? <p role="alert" className="text-[13px] font-bold text-p-danger">{state.message}</p> : null}
    </form>
  );
}
