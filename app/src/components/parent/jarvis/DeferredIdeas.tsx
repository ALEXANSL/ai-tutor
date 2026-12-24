"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { addIdeaAction, updateIdeaAction, type DecisionResult } from "@/app/actions/brainstorm";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import { MAX_IDEA_LENGTH, addDays, dayLabel, type DeferredIdea } from "@/lib/deferred-ideas";

const secondary = "min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";

type Idea = DeferredIdea & { back: { since: string; plan: boolean } | null };

/** Ideas to return to later. On their day, or once the plan is approved, they appear on the JARVIS overview; nothing starts by itself. */
export function DeferredIdeas({ sessionId, ideas, today, planOpen }: { sessionId: string; ideas: Idea[]; today: string; planOpen: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState({ text: "", reason: "", due: addDays(today, 7), afterPlan: false });
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const requestId = useRef<string | null>(null);
  const edit = (changes: Partial<typeof form>) => { setForm(f => ({ ...f, ...changes })); requestId.current = null; };

  const run = (action: () => Promise<DecisionResult>, done: string, after?: () => void) => start(async () => {
    setMessage(null);
    const result = await action().catch((): DecisionResult => ({ status: "error", message: "Зв’язок перервався. Спробуй ще раз." }));
    setMessage(result.status === "ok" ? { error: false, text: done } : { error: true, text: result.message });
    if (result.status === "ok") { after?.(); router.refresh(); }
  });

  return (
    <Panel id="later" title="Повернутися пізніше">
      {ideas.length > 0 && (
        <ul className="mb-4">
          {ideas.map(i => (
            <li key={i.id} className="border-t border-p-line py-3 first:border-t-0">
              <p className="font-semibold wrap-anywhere">{i.text}</p>
              {i.reason && <p className="text-[14px] wrap-anywhere">Чому відкладено: {i.reason}</p>}
              <p className={`text-[13px] ${i.back ? "font-bold" : "text-p-muted"}`}>
                {i.back ? `${i.back.plan ? "План погоджено, час повернутися" : "Час повернутися"} · ${dayLabel(i.back.since)}`
                  : `${i.after ? "Нагадати, коли погодиш план, але не пізніше" : "Нагадати"} · ${dayLabel(i.due)}`}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={pending} className={secondary} onClick={() => {
                  const due = addDays(!i.back && i.due > today ? i.due : today, 7);
                  run(() => updateIdeaAction(sessionId, i.id, due), `Нагадаю ${dayLabel(due)}.`);
                }}>Ще на тиждень</button>
                <button type="button" disabled={pending} className={secondary} onClick={() => run(() => updateIdeaAction(sessionId, i.id), "Ідею закрито. Більше не нагадуватиму.")}>Закрити</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="grid gap-2 min-[820px]:grid-cols-[1fr_1fr_auto_auto] min-[820px]:items-end" onSubmit={event => {
        event.preventDefault();
        requestId.current ??= crypto.randomUUID();
        const { afterPlan, ...fields } = form;
        const idea = { id: requestId.current, ...fields, ...(planOpen && afterPlan ? { after: "plan" as const } : {}) };
        run(() => addIdeaAction(sessionId, idea), idea.after ? `Нагадаю, коли погодиш план, але не пізніше ${dayLabel(form.due)}.` : `Нагадаю ${dayLabel(form.due)}.`, () => edit({ text: "", reason: "", afterPlan: false }));
      }}>
        <label className="text-[13px] font-bold">Ідея<input required minLength={3} maxLength={MAX_IDEA_LENGTH} value={form.text} onChange={e => edit({ text: e.target.value })} className={`${parentInput} mt-1 font-normal`} /></label>
        <label className="text-[13px] font-bold">Чому не зараз<input placeholder="Необов’язково" maxLength={MAX_IDEA_LENGTH} value={form.reason} onChange={e => edit({ reason: e.target.value })} className={`${parentInput} mt-1 font-normal`} /></label>
        <label className="text-[13px] font-bold">{planOpen && form.afterPlan ? "Не пізніше" : "Коли нагадати"}<input type="date" required min={today} value={form.due} onChange={e => edit({ due: e.target.value })} className={`${parentInput} mt-1 font-normal`} /></label>
        <button type="submit" disabled={pending || form.text.trim().length < 3 || !form.due} className={parentButton}>Відкласти</button>
        {planOpen && <label className="flex min-h-11 items-center gap-2 text-[14px] min-[820px]:col-span-full">
          <input type="checkbox" checked={form.afterPlan} onChange={e => edit({ afterPlan: e.target.checked })} className="size-5" />Нагадати раніше, щойно я погоджу план розробки
        </label>}
      </form>
      <p role={message?.error ? "alert" : "status"} className={message ? `mt-2 font-bold ${message.error ? "text-p-danger" : ""}` : "sr-only"}>{message?.text}</p>
      <p className="mt-2 text-[13px] text-p-muted">Тоді ідея з’явиться на головній сторінці кабінету. Сама вона нічого не запускає.</p>
    </Panel>
  );
}
