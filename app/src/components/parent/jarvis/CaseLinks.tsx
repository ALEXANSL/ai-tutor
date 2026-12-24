"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { linkDiscussionAction, setPrivateAction, type DecisionResult } from "@/app/actions/brainstorm";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";

const secondary = "min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";

/** Which case the discussion belongs to, and whether it takes part in the memory at all. Moves no message. */
export function CaseLinks({ sessionId, earlier, isPrivate, choices }: {
  sessionId: string; earlier?: string; isPrivate: boolean;
  /** `null` when the list could not be read. */
  choices: { id: string; title: string }[] | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const run = (action: () => Promise<DecisionResult>, done: string) => start(async () => {
    setMessage(null);
    const result = await action().catch((): DecisionResult => ({ status: "error", message: "Зв’язок перервався. Спробуй ще раз." }));
    setMessage(result.status === "ok" ? { error: false, text: done } : { error: true, text: result.message });
    if (result.status === "ok") { setChosen(""); router.refresh(); }
  });

  return (
    <Panel title="До якої справи належить">
      {isPrivate ? (
        <p>Це приватна розмова. Вона не бере нічого з пам’яті й нічого туди не додає. Записане раніше збережено, але приховано.</p>
      ) : earlier ? (
        <div className="space-y-3">
          <p className="wrap-anywhere">Продовжує «{earlier}». ШІ враховують його висновок і твої рішення з нього.</p>
          <button type="button" disabled={pending} className={secondary} onClick={() => run(() => linkDiscussionAction(sessionId, null), "Тепер це окрема справа.")}>Зробити окремою справою</button>
        </div>
      ) : !choices ? <p role="alert">Не вдалося прочитати список обговорень. Онови сторінку.</p>
      : choices.length ? (
        <form className="flex flex-col gap-2 min-[820px]:flex-row min-[820px]:items-end" onSubmit={event => { event.preventDefault(); run(() => linkDiscussionAction(sessionId, chosen), "Обговорення під’єднано."); }}>
          <label className="min-w-0 flex-1 text-[13px] font-bold">Це окрема справа. Під’єднати до попереднього обговорення
            <select required value={chosen} onChange={event => setChosen(event.target.value)} className={`${parentInput} mt-1 w-full font-normal`}>
              <option value="">Вибери обговорення</option>
              {choices.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
          <button type="submit" disabled={pending || !chosen} className={parentButton}>Під’єднати</button>
        </form>
      ) : <p>Це окрема справа. Інших обговорень поки немає.</p>}
      <div className="mt-4 border-t border-p-line pt-4">
        <button type="button" disabled={pending} className={secondary}
          onClick={() => run(() => setPrivateAction(sessionId, !isPrivate), isPrivate ? "Розмова знову бере участь у пам’яті." : "Розмова тепер приватна.")}>
          {isPrivate ? "Повернути в пам’ять" : "Зробити приватною"}
        </button>
        {!isPrivate && <p className="mt-2 text-[13px] text-p-muted">Приватна розмова не потрапляє в пам’ять інших справ, пошук за змістом і нагадування. Назва лишається в списку обговорень.</p>}
      </div>
      <p role={message?.error ? "alert" : "status"} className={message ? `mt-2 font-bold ${message.error ? "text-p-danger" : ""}` : "sr-only"}>{message?.text}</p>
    </Panel>
  );
}
