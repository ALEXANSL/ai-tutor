"use client";

import { useActionState, useContext, useState } from "react";
import { saveJarvisName } from "@/app/actions/jarvis-name";
import { parentButton, parentInput } from "@/app/parent/ui";
import { DEFAULT_NAME, NAME_LIMIT } from "@/lib/jarvis-name";
import { NameContext } from "./Name";

export function NameForm() {
  const saved = useContext(NameContext);
  const [draft, setDraft] = useState<string | null>(null);
  const [result, submit, pending] = useActionState(async (previous: { ok: boolean; message: string }, form: FormData) => {
    const next = await saveJarvisName(previous, form);
    if (next.ok) setDraft(null);
    return next;
  }, { ok: false, message: "" });
  if (saved === undefined) return <p role="status">Не вдалося завантажити ім’я. Онови сторінку.</p>;
  return (
    <form id="assistant-name" action={submit} className="scroll-mt-20 space-y-3">
      <label className="block font-bold" htmlFor="assistant-label">Ім’я асистента</label>
      <input id="assistant-label" name="name" className={parentInput} maxLength={NAME_LIMIT}
        value={draft ?? saved ?? DEFAULT_NAME} onChange={e => setDraft(e.target.value)}
        required readOnly={pending} autoComplete="off" aria-describedby="assistant-hint" />
      <p id="assistant-hint" className="text-sm text-p-muted">На головній і в діалозі на всіх пристроях родини. Ім’я дитячого репетитора не зміниться.</p>
      <div className="flex flex-wrap gap-2">
        <button className={parentButton} disabled={pending}>Зберегти ім’я</button>
        <button type="submit" name="intent" value="reset" formNoValidate disabled={pending}
          className="min-h-11 rounded-xl border border-p-line px-3">
          Повернути «{DEFAULT_NAME}»
        </button>
      </div>
      <p role="status">{pending ? "Зберігаю…" : result.message}</p>
    </form>
  );
}
