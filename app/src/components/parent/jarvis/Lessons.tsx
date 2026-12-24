"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { addLessonAction, changeLessonAction, deleteLessonAction } from "@/app/actions/jarvis-lessons";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import type { DevOwner } from "@/lib/brainstorm";
import { OWNER_NAME } from "@/lib/handoff";
import { ENOUGH, MAX_LESSON_LENGTH, effect, lessonText, tally, type Judged, type Lesson, type Tally } from "@/lib/lesson";

const secondary = "min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";
const OWNERS: DevOwner[] = ["claude", "codex"];
const share = (t: Tally) => (t.total ? `повернуто ${t.returned} з ${t.total}` : "результатів немає");

function OwnerBoxes({ value, onChange, disabled }: { value: DevOwner[]; onChange: (o: DevOwner[]) => void; disabled?: boolean }) {
  return <div className="flex flex-wrap gap-x-5">{OWNERS.map(o => (
    <label key={o} className="flex min-h-11 items-center gap-2 text-[14px]">
      <input type="checkbox" className="size-5 shrink-0" disabled={disabled} checked={value.includes(o)} onChange={e => onChange(OWNERS.filter(x => (x === o ? e.target.checked : value.includes(x))))} />{OWNER_NAME[o]}
    </label>))}</div>;
}

/** `null` when a list could not be read. */
export function Lessons({ lessons, judged, timeZone }: { lessons: Lesson[] | null; judged: Judged[] | null; timeZone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ error: boolean; text: string; about?: string } | null>(null);
  const [draft, setDraft] = useState<{ id?: string; text: string; owners: DevOwner[] }>({ text: "", owners: OWNERS });
  const [edits, setEdits] = useState<Record<string, string>>({});
  const run = (action: () => Promise<DecisionResult>, done: string, about?: string, after?: () => void) => start(async () => {
    setMessage(null);
    const r = await action().catch((): DecisionResult => ({ status: "error", message: "Зв’язок перервався. Онови сторінку й перевір, чи збережено." }));
    setMessage(r.status === "ok" ? { error: false, text: done, about } : { error: true, text: r.message, about });
    if (r.status === "ok") after?.();
    if (r.status === "ok" || r.stale) router.refresh();
  });
  const day = (at: string) => new Date(at).toLocaleDateString("uk-UA", { timeZone, day: "numeric", month: "long", year: "numeric" });
  const note = (about?: string) => message && message.about === about && <p role={message.error ? "alert" : "status"} className={`mt-2 font-bold ${message.error ? "text-p-danger" : ""}`}>{message.text}</p>;

  return <>
    <Panel title="Якість результатів">
      {!judged ? <p role="alert">Не вдалося прочитати журнал завдань. Онови сторінку.</p>
        : !judged.length ? <p className="text-[14px] text-p-muted">Перевірених результатів ще немає. Вони з’являться, коли ти приймеш або повернеш першу роботу.</p>
        : <ul className="space-y-1">{OWNERS.map(o => <li key={o}><b>{OWNER_NAME[o]}:</b> {share(tally(judged.filter(j => j.owner === o)))}</li>)}</ul>}
    </Panel>
    <Panel title="Правила">
      {!lessons ? <p role="alert">Не вдалося прочитати уроки. Онови сторінку.</p>
        : !lessons.length ? <p className="text-[14px] text-p-muted">Правил ще немає. Повертаючи роботу, познач «Це правило й на майбутнє» або додай правило нижче.</p>
        : <ul>{lessons.map(l => {
          const text = lessonText(l), e = judged && effect(l, judged), edited = edits[l.id] ?? text;
          const change = (c: Parameters<typeof changeLessonAction>[2], done: string) => run(() => changeLessonAction(l.id, l.version, c), done, l.id, () => setEdits(({ [l.id]: _done, ...rest }) => rest));
          return <li key={l.id} className="border-t border-p-line py-4 first:border-t-0 first:pt-0">
            <p className={`font-bold wrap-anywhere ${l.off ? "text-p-muted" : ""}`}>{text}</p>
            <p className="text-[14px] text-p-muted">
              {l.off ? "Вимкнено" : `Діє для ${l.owners.map(o => OWNER_NAME[o]).join(" і ")}`} · {day(l.versions.at(-1)!.at)}
              {l.source && <> · <Link className="font-bold text-p-primary" href={`/parent/brainstorm/${l.source.roomId}/memory#tasks`}>із зауваження до {l.source.task}</Link></>}
            </p>
            {e && !l.off && <p className="text-[14px]">До правила {share(e.before)}, після — {share(e.after)}.{(e.before.total < ENOUGH || e.after.total < ENOUGH) && " Для висновку замало даних."}</p>}
            <details><summary className="min-h-11 cursor-pointer py-2.5 text-[14px] font-bold">Змінити</summary>
              <div className="space-y-3 pb-2">
                <form className="space-y-2" onSubmit={ev => { ev.preventDefault(); change({ kind: "edit", text: edited }, "Нову версію збережено."); }}>
                  <textarea aria-label="Текст правила" required minLength={3} maxLength={MAX_LESSON_LENGTH} rows={3} value={edited} onChange={ev => setEdits(all => ({ ...all, [l.id]: ev.target.value }))} className={`${parentInput} w-full py-2.5`} />
                  <button type="submit" disabled={pending || edited.trim().length < 3 || edited.trim() === text} className={secondary}>Зберегти нову версію</button>
                </form>
                <div><p className="text-[13px] font-bold">Для кого</p>
                  <OwnerBoxes value={l.owners} disabled={pending} onChange={owners => { if (owners.length) change({ kind: "owners", owners }, "Виконавців змінено."); }} /></div>
                {l.versions.length > 1 && <div><p className="text-[13px] font-bold">Попередні версії</p>
                  <ul>{l.versions.slice(0, -1).map((v, index) => <li key={index} className="flex flex-wrap items-center justify-between gap-2 border-t border-p-line py-2 text-[14px]">
                    <span className="min-w-0 flex-1 wrap-anywhere">{v.text} <span className="text-p-muted">· {day(v.at)}</span></span>
                    <button type="button" disabled={pending || v.text === text} className={secondary} onClick={() => change({ kind: "restore", index }, "Попередню версію повернуто.")}>Повернути</button>
                  </li>)}</ul></div>}
                <div className="flex flex-wrap gap-2">
                  {l.off ? <button type="button" disabled={pending} className={secondary} onClick={() => change({ kind: "on" }, "Правило знову діє.")}>Увімкнути</button>
                    : <button type="button" disabled={pending} className={secondary} onClick={() => change({ kind: "off" }, "Правило вимкнено.")}>Вимкнути</button>}
                </div>
                <details><summary className="min-h-11 cursor-pointer py-2.5 text-[14px] font-bold text-p-danger">Забути правило</summary>
                  <p className="mb-2 text-[14px]">Правило зникне з усіма версіями. Зауваження залишиться в журналі завдання, а вже скопійовані тексти не зміняться.</p>
                  <button type="button" disabled={pending} className={secondary} onClick={() => run(() => deleteLessonAction(l.id), "Правило забуто.")}>Забути назавжди</button></details>
              </div>
            </details>
            {note(l.id)}
          </li>;
        })}</ul>}
      {note()}
    </Panel>
    <Panel title="Додати правило">
      <form className="space-y-2" onSubmit={ev => {
        ev.preventDefault();
        // The same id after a lost answer: a second tap adds no second rule.
        const lesson = { ...draft, id: draft.id ?? crypto.randomUUID() };
        setDraft(lesson);
        run(() => addLessonAction(lesson), "Правило додано.", undefined, () => setDraft({ text: "", owners: OWNERS }));
      }}>
        <textarea aria-label="Нове правило" placeholder="Наприклад: перевіряй екран на телефоні" required minLength={3} maxLength={MAX_LESSON_LENGTH} rows={2} value={draft.text}
          onChange={ev => setDraft(d => ({ text: ev.target.value, owners: d.owners }))} className={`${parentInput} w-full py-2.5`} />
        <OwnerBoxes value={draft.owners} onChange={owners => setDraft(d => ({ text: d.text, owners }))} />
        <button type="submit" disabled={pending || draft.text.trim().length < 3 || !draft.owners.length} className={parentButton}>Додати правило</button>
      </form>
    </Panel>
  </>;
}
