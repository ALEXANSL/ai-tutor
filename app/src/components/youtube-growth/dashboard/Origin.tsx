"use client";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { Kind, LinkInput, LinkState, VideoLink } from "@/lib/youtube-growth/contracts";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { ask } from "../api";
import { Field, Note, button, card, field, mainButton } from "../ui";

export const NO_GROUP = "-", LANGUAGE = { uk: "Українська", en: "Англійська" };
const TYPE: Record<VideoLink["type"], string> = { lesson: "Урок", course_module: "Модуль курсу", news: "Новини ШІ", short: "Short з уроку", other: "Інше відео застосунку" };
/** The rest of the page learns about it without asking Google again. */
export type OnLinked = (videoId: string, link: VideoLink | null) => void;
interface Related { id: string; title: string; format: string; to: { href: string; onClick: (e: MouseEvent) => void } }

/** What the video was made from, and what else was made from the same lesson. */
export function Origin({ kind, videoId, link: now, related, unavailable, canManage, onLinked }: { kind: Kind; videoId: string; link: VideoLink | null; related: Related[]; unavailable: boolean; canManage: boolean; onLinked: OnLinked }) {
  return <section className={`${card} grid grid-cols-1 gap-3 break-words`}>
    <h3 className="text-lg font-bold">З чого зроблено</h3>
    {unavailable ? <p className="text-sm">Список уроків застосунку зараз не прочитався. Онови сторінку трохи пізніше.</p>
      : now ? <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3 text-sm">
        <div><dt className="text-[13px] text-p-muted">{TYPE[now.type]}</dt><dd>{now.lessonId ? <a href={`/parent/studio/presentations/${now.lessonId}`} className="inline-flex min-h-11 items-center font-bold text-p-primary">{now.lessonTitle || "Без назви"}</a> : now.lessonTitle || "Без назви"}</dd></div>
        <div><dt className="text-[13px] text-p-muted">{kind === "kids" ? "Предмет" : "Курс"}</dt><dd>{now.group ?? "Не вказано"}</dd></div>
        <div><dt className="text-[13px] text-p-muted">Мова</dt><dd>{LANGUAGE[now.language]}</dd></div>
        <div><dt className="text-[13px] text-p-muted">Звідки відомо</dt><dd>{now.by === "app" ? "Відео викладав застосунок" : "Зв’язано вручну"}</dd></div>
      </dl> : <p className="text-sm">Не зіставлено. Це відео викладав не застосунок, тож урок невідомий.</p>}
    {related.length > 0 && <div><h4 className="font-bold">З цього ж уроку</h4><ul className="grid">{related.map(r => <li key={r.id}><a {...r.to} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">{r.title} · {r.format}</a></li>)}</ul>
      <p className="text-[13px] text-p-muted">Скільки людей перейшло з Short на урок, YouTube не повідомляє.</p></div>}
    {GROWTH_FLAGS.links && canManage && !unavailable && now?.by !== "app" && <Relink kind={kind} videoId={videoId} linked={!!now} onSaved={state => onLinked(videoId, state.link)} />}
  </section>;
}

function Relink({ kind, videoId, linked, onSaved }: { kind: Kind; videoId: string; linked: boolean; onSaved: (s: LinkState) => void }) {
  const [state, setState] = useState<LinkState | null>(null), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [said, setSaid] = useState("");
  const [lessonId, setLesson] = useState(""), [short, setShort] = useState(false), [undo, setUndo] = useState<LinkInput["target"] | undefined>(undefined);
  const path = `${kind}/videos/${videoId}/link`, result = useRef<HTMLDivElement>(null);
  useEffect(() => { if (said || error) result.current?.focus(); }, [said, error]);
  const targetOf = (l: VideoLink | null): LinkInput["target"] => l?.lessonId ? { lessonId: l.lessonId, short: l.type === "short" } : null;

  async function start() {
    setBusy(true); setError(""); setSaid(""); setUndo(undefined);
    const answer = await ask<LinkState>(path); setBusy(false);
    if (!answer.ok) return setError(answer.message);
    const was = targetOf(answer.data.link);
    setState(answer.data); setLesson(was?.lessonId ?? ""); setShort(was?.short ?? false); setOpen(true);
  }
  async function save(target: LinkInput["target"], text: string, canUndo = true) {
    if (!state) return;
    setBusy(true); setError(""); setSaid("");
    const answer = await ask<LinkState>(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: state.version, target }) });
    setBusy(false); setOpen(false); setUndo(undefined);
    if (!answer.ok) { setState(null); return setError(answer.message); }
    if (canUndo) setUndo(targetOf(state.link));
    setState(answer.data); setSaid(text); onSaved(answer.data);
  }
  const groups = [...new Set(state?.lessons.map(l => l.group ?? ""))];
  return <div className="grid grid-cols-1 gap-3 border-t border-p-line pt-3">
    <div ref={result} tabIndex={-1} role="status" className="outline-none">
      {error && <Note tone="bad" title="Не змінено">{error}</Note>}
      {said && <Note tone="ok" title="Готово" action={undo !== undefined && <button type="button" className={button} disabled={busy} onClick={() => void save(undo, "Повернуто, як було.", false)}>Повернути, як було</button>}>{said} На YouTube нічого не змінилося.</Note>}
    </div>
    {open && state ? <form className="grid grid-cols-1 gap-3" onSubmit={e => { e.preventDefault(); void save({ lessonId, short }, "Відео зв’язано з уроком."); }}>
      <Field label={kind === "kids" ? "Урок" : "Модуль"}><select autoFocus className={field} value={lessonId} onChange={e => setLesson(e.target.value)}><option value="">Вибери</option>{groups.map(g => <optgroup key={g} label={g || "Інше"}>{state.lessons.filter(l => (l.group ?? "") === g).map(l => <option key={l.id} value={l.id}>{l.title}{l.language === "en" && " (EN)"}</option>)}</optgroup>)}</select></Field>
      <label className="flex min-h-11 items-center gap-3 text-sm font-bold"><input type="checkbox" className="size-5" checked={short} onChange={e => setShort(e.target.checked)} />Це Short, а не повне відео</label>
      <div className="flex flex-wrap gap-3"><button className={mainButton} disabled={busy || !lessonId}>{busy ? "Зберігаємо…" : "Зв’язати"}</button>
        {state.link && <button type="button" className={button} disabled={busy} onClick={() => void save(null, "Зв’язок прибрано.")}>Прибрати зв’язок</button>}
        <button type="button" className={button} disabled={busy} onClick={() => setOpen(false)}>Скасувати</button></div>
    </form> : <div><button type="button" className={button} disabled={busy} onClick={() => void start()}>{busy ? "Зачекай…" : linked ? "Змінити зв’язок" : "Зв’язати з уроком"}</button></div>}
  </div>;
}
