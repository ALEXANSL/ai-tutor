"use client";
import { useState } from "react";
import { addPlanNoteAction } from "@/app/actions/studio";
import { studioPlanHasRemarks, type StudioProject } from "@/lib/studio";
import { parentButton, parentInput } from "@/app/parent/ui";

/**
 * D-264 (Alex 2026-12-29: «Опція зауважень та можливість їх додавання має бути на кожному етапі»):
 * the open remarks to the course plan and one button that sends the team back to work. While the team
 * is busy the remark waits and is taken at the next step.
 */
export function PlanRemarks({ id, project, disabled, onRevise }: { id: string; project: StudioProject; disabled: boolean; onRevise: (remark: string) => Promise<boolean> }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [note, setNote] = useState(""), [error, setError] = useState("");
  const ready = project.state === "plan_ready", open = ready && studioPlanHasRemarks(project);
  const last = project.planReview?.at(-1);
  async function send() {
    const remark = text.trim();
    setBusy(true); setNote(""); setError("");
    try {
      if (ready) { if (await onRevise(remark)) setText(""); return; }
      const result = await addPlanNoteAction({ id, text: remark });
      if (result.status === "error") { setError(result.message); return; }
      setText(""); setNote("Зауваження передано. Команда врахує його на найближчому кроці й перевірить план ще раз.");
    } catch { setError("Не вдалося передати зауваження. Спробуй ще раз."); }
    finally { setBusy(false); }
  }
  return <section aria-label="Зауваження до плану" className="rounded-2xl border border-p-line bg-p-surface p-5 text-sm leading-relaxed">
    <h2 className="text-lg font-bold">Зауваження до плану</h2>
    {open && last && <div role="status" className="mt-2"><p className="font-bold">Рецензент ще має зауваження:</p>
      {last.forAlex.length ? <ul className="mt-1 list-disc space-y-1 pl-5">{last.forAlex.map((issue, i) => <li key={i} className="break-words"><b>{issue.where}:</b> {issue.problem}{issue.fix ? ` Що зробити: ${issue.fix}` : ""}</li>)}</ul> : <p className="mt-1">{last.report}</p>}</div>}
    {!!project.planNotes?.length && <details className="mt-2"><summary className="inline-flex min-h-11 cursor-pointer items-center font-bold">Твої зауваження ({project.planNotes.length})</summary><ul className="list-disc space-y-1 pl-5">{project.planNotes.map((item, i) => <li key={i} className="whitespace-pre-wrap break-words">{item}</li>)}</ul></details>}
    <label className="mt-3 block font-bold">Твоє зауваження{open ? " (необов’язково)" : ""}
      <textarea value={text} onChange={event => setText(event.target.value)} rows={3} maxLength={3000} disabled={busy || disabled} className={`${parentInput} mt-1 w-full py-2 font-normal`} placeholder="Наприклад: у модулі 2 додати приклад для майстерні з ремонту; модуль 4 почати з готового результату." />
    </label>
    <button type="button" disabled={busy || disabled || (!open && text.trim().length < 3)} onClick={() => void send()} className={`${parentButton} mt-3`}>{busy ? "Передаємо…" : ready ? "Доопрацювати план" : "Передати команді"}</button>
    <p className="mt-2 text-xs text-p-muted">{ready ? "Команда виправить план і рецензент перевірить його знову, доки не лишиться серйозних зауважень. Одне коло коштує приблизно $0.35 з ліміту курсу." : "Роботу зупиняти не треба: команда візьме зауваження на найближчому кроці."}</p>
    {note && <p role="status" className="mt-2 font-bold text-p-primary">{note}</p>}
    {error && <p role="alert" className="mt-2 text-p-danger">{error}</p>}
  </section>;
}
