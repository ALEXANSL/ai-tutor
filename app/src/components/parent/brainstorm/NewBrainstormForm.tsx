"use client";

import {teamFor} from "@/lib/brainstorm-team";
import { useActionState, useState } from "react";
import { createBrainstormAction, type CreateState } from "@/app/actions/brainstorm";
import { parentButton, parentInput } from "@/app/parent/ui";
import { DEFAULT_ROUNDS } from "@/lib/brainstorm";
import { MAX_ATTACHMENTS, type MaterialRequest } from "@/lib/brainstorm-materials";
import { RoundsPicker } from "@/components/parent/jarvis/RoundsPicker";
import { MaterialsPicker } from "./MaterialsPicker";

const idle: CreateState = { status: "idle" };

export function NewBrainstormForm({ fromId }: { fromId?: string }) {
  const [state, action, pending] = useActionState(createBrainstormAction, idle);
  const [materials, setMaterials] = useState<MaterialRequest[]>([]);
  const [rounds, setRounds] = useState<number>(DEFAULT_ROUNDS);
  const [question,setQuestion] = useState("");
  const selection = teamFor(question);
  const files = materials.filter(m => m.kind === "file").length;
  return (
    <form action={action} className="space-y-3">
      {fromId ? <input type="hidden" name="from" value={fromId} /> : null}
      <input type="hidden" name="materials" value={JSON.stringify(materials)} />
      <label className="block text-sm font-bold">
        Питання або ідея
        <textarea
          name="question" value={question} onChange={e=>setQuestion(e.target.value)}
          required
          rows={4}
          autoFocus
          maxLength={8000}
          placeholder="Наприклад: як зробити уроки історії цікавішими для дитини 11 років?"
          className={`${parentInput} mt-1 block min-h-28 py-2`}
        />
      </label>

      {question.trim() && <div className="rounded-2xl bg-p-bg p-4">
        <h3 className="font-bold">Хто готує обговорення</h3>
        {selection.team.map(t=><p key={t.role}>{t.role} · {t.skill}</p>)}
        {selection.selection && <div className="mt-2 space-y-2 text-sm">
          <p>Спершу перевіримо попит і новини з дозволеної бібліотеки. Можна додати файл TXT або CSV. Якщо даних замало, ти зможеш одним натисканням обрати обговорення гіпотез.</p>
          <details><summary className="cursor-pointer font-bold">Формат даних про попит</summary>
            <p className="break-words">Попит;Тема;РРРР-ММ-ДД;Попередній;Останній;URL</p>
          </details>
        </div>}
      </div>}
      <fieldset className="space-y-2 rounded-xl border border-p-line px-3 py-2.5">
        <legend className="px-1 text-sm font-bold">Матеріали для ШІ (за бажанням)</legend>
        <label className="flex min-h-11 items-start gap-2 text-[14px]">
          <input type="checkbox" name="library" defaultChecked className="mt-1 size-5" />
          <span>Показати ШІ, що вже є в застосунку: уроки, презентації, відео, книги й опубліковані новини <span className="text-p-muted">(щоб не пропонували зробити наново те, що вже є)</span></span>
        </label>
        {materials.length ? (
          <ul className="space-y-1 text-[14px]">
            {materials.map((m, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span>{m.kind === "file" ? "📎" : "📚"} {m.kind === "file" ? m.name : m.title}</span>
                <button type="button" className="min-h-11 px-2 text-[13px] font-bold text-p-muted" onClick={() => setMaterials(list => list.filter((_, j) => j !== i))} aria-label="Прибрати">✕</button>
              </li>
            ))}
          </ul>
        ) : null}
        <MaterialsPicker disabled={pending || materials.length >= MAX_ATTACHMENTS} onAdd={list => { setMaterials(cur => [...cur, ...list].slice(0, MAX_ATTACHMENTS)); }} />
      </fieldset>

      <RoundsPicker value={rounds} onChange={setRounds} />
      {fromId ? null : (
        <label className="flex min-h-11 items-start gap-2 text-[14px]">
          <input type="checkbox" name="private" className="mt-1 size-5" />
          <span>Приватна розмова без пам’яті <span className="text-p-muted">(її висновки не потраплять у пам’ять справ, пошук за змістом і нагадування)</span></span>
        </label>
      )}
      <button type="submit" disabled={pending} className={parentButton}>{pending ? (files ? "ШІ читає файли й створює обговорення…" : "Створюю…") : "Почати обговорення"}</button>
      {state.status === "error" && state.message ? <p role="alert" className="text-[13px] font-bold text-p-danger">{state.message}</p> : null}
    </form>
  );
}
