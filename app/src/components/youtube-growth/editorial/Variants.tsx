"use client";
import { useRef, useState } from "react";
import type { Action, Variant, VariantContent } from "@/lib/youtube-growth/contracts";
import { titleCheck } from "@/lib/youtube-growth/decisions";
import { ask } from "../api";
import { Field, Note, button, card, field, mainButton } from "../ui";
import { FIELD, summaryOf } from "./words";

const area = `${field} min-h-24 py-2`, SLOTS = [1, 2, 3] as const;
const EMPTY = { text: "", why: "", brief: "", alt: "", source: "", rights: false };
type Draft = typeof EMPTY;
const toDraft = (c: VariantContent | undefined): Draft => !c ? EMPTY : c.field === "title" ? { ...EMPTY, text: c.text, why: c.why } : { ...EMPTY, brief: c.brief, alt: c.alt, source: c.source, why: c.why, rights: true };
const latest = (a: Action, slot: number) => a.variants.find(v => v.slot === slot);

/** Up to three variants, each with all its versions. Nothing written is ever overwritten. */
export function Variants({ action: a, editable, busy, onChanged, reload, onApprove }: { action: Action; editable: boolean; busy: boolean; onChanged: (a: Action) => void; reload: () => Promise<Action | null>; onApprove?: (id: string) => void }) {
  const [slot, setSlot] = useState<number | null>(null), [draft, setDraft] = useState<Draft>(EMPTY), [picked, setPicked] = useState("");
  const [saving, setSaving] = useState(false), [error, setError] = useState(""), [newer, setNewer] = useState<Action | null>(null), message = useRef<HTMLDivElement>(null);
  const written = SLOTS.flatMap(s => latest(a, s) ?? []), free = SLOTS.find(s => !latest(a, s)), isTitle = a.plan.field === "title";
  const open = (s: number, from?: Variant) => { setSlot(s); setDraft(toDraft(from?.content)); setError(""); setNewer(null); };

  async function save(on: Action = a) {
    if (!slot) return;
    const content = isTitle ? { field: "title", text: draft.text, why: draft.why } : { field: "thumbnail", brief: draft.brief, alt: draft.alt, source: draft.source, why: draft.why, rights: draft.rights };
    setSaving(true); setError(""); setNewer(null);
    const answer = await ask<Action>(`${a.kind}/actions/${a.id}/variants`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: on.version, slot, content }) });
    if (answer.ok) { setSaving(false); setSlot(null); return onChanged(answer.data); }
    // Another tab was faster. What is written here stays, and the newer one is shown next to it.
    const now = answer.code === "version_conflict" ? await reload() : null;
    setSaving(false); setError(answer.message); setNewer(now); requestAnimationFrame(() => message.current?.focus());
  }
  const check = isTitle && draft.text.trim() ? titleCheck(draft.text.trim(), a.title, written.filter(v => v.slot !== slot).map(v => summaryOf(v.content)), a.kind === "adult") : null;
  const full = isTitle ? draft.text.trim() && draft.why.trim() && !check?.problem : draft.brief.trim() && draft.alt.trim() && draft.source.trim() && draft.why.trim() && draft.rights;
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch })), theirs = newer && slot ? latest(newer, slot) : undefined;

  return <section className={`${card} grid grid-cols-1 gap-4 break-words`}>
    <h3 className="text-lg font-bold">Варіанти</h3>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] items-start gap-3">
      <Preview videoId={a.videoId} name="Зараз" title={a.title || "Назва на YouTube"} />
      {written.map(v => <div key={v.slot} className="grid min-w-0 grid-cols-1 gap-2">
        <Preview videoId={a.videoId} name={`Варіант ${v.slot}${v.version > 1 ? `, версія ${v.version}` : ""}${v.id === a.chosenId ? " ✓ схвалено" : ""}`} title={v.content.field === "title" ? v.content.text : a.title} cover={v.content.field === "thumbnail" ? v.content.brief : undefined} />
        <p className="text-sm text-p-muted">Чому: {v.content.why}</p>
        {onApprove && <label className="flex min-h-11 items-center gap-3 text-sm font-bold"><input type="radio" name={`pick-${a.id}`} className="size-5" checked={picked === v.id} onChange={() => setPicked(v.id)} />Вибрати варіант {v.slot}</label>}
        {editable && slot !== v.slot && <div><button type="button" className={button} disabled={busy || saving} onClick={() => open(v.slot, v)}>Редагувати варіант {v.slot}</button></div>}
        {v.version > 1 && <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3 font-bold text-p-primary">Попередні версії</summary><ul className="grid grid-cols-1 gap-2">{a.variants.filter(o => o.slot === v.slot && o.id !== v.id).map(o => <li key={o.id}>Версія {o.version}: {summaryOf(o.content)}{editable && <div><button type="button" className={`${button} mt-1`} onClick={() => open(v.slot, o)}>Узяти версію {o.version}</button></div>}</li>)}</ul></details>}
      </div>)}
    </div>
    {onApprove && <div><button type="button" className={mainButton} disabled={busy || !written.some(v => v.id === picked)} onClick={() => onApprove(picked)}>Схвалити в застосунку</button></div>}
    {editable && !slot && free && <div><button type="button" className={written.length ? button : mainButton} disabled={busy} onClick={() => open(free)}>Додати варіант {free}</button></div>}
    {slot && editable && <form className="grid grid-cols-1 gap-3 border-t border-p-line pt-4" onSubmit={e => { e.preventDefault(); void save(newer ?? a); }}>
      <h4 className="font-bold">{FIELD[a.plan.field]}, варіант {slot}</h4>
      <div ref={message} tabIndex={-1} role="alert" className="outline-none">{error && (newer ? <Note tone="bad" title="Це рішення вже змінили в іншій вкладці" action={<>{theirs && <button type="button" className={button} onClick={() => open(slot, theirs)}>Узяти новіший текст</button>}<button className={button} disabled={saving || !full}>Зберегти мій як наступну версію</button></>}>Твій текст лишився у формі, нічого не перезаписано.{theirs && ` Зараз у цьому варіанті: «${summaryOf(theirs.content)}».`}</Note> : <Note tone="bad" title="Не збережено">{error} Твій текст лишився у формі.</Note>)}</div>
      {isTitle ? <><Field label="Нова назва"><input autoFocus className={field} required maxLength={100} value={draft.text} onChange={e => set({ text: e.target.value })} aria-describedby="growth-title-check" /></Field>
        <div id="growth-title-check" aria-live="polite" className="grid grid-cols-1 gap-1 text-sm"><span className="text-p-muted">{draft.text.length} зі 100 знаків</span>{check?.problem && <span className="font-bold">⚠ Так назвати не можна: {check.problem}.</span>}{check?.hints.map(h => <span key={h}>• {h}</span>)}</div>
        {draft.text.trim() && <Preview videoId={a.videoId} name="Так це виглядатиме на телефоні" title={draft.text} />}</>
        : <><p className="text-[13px] text-p-muted">Тут завдання для обкладинки. Саму картинку зроби окремо й постав у Studio.</p>
          <Field label="Що на обкладинці"><textarea autoFocus className={area} required maxLength={1000} value={draft.brief} onChange={e => set({ brief: e.target.value })} /></Field>
          <Field label="Опис для тих, хто не бачить"><input className={field} required maxLength={300} value={draft.alt} onChange={e => set({ alt: e.target.value })} /></Field>
          <Field label="Звідки зображення"><input className={field} required maxLength={300} value={draft.source} onChange={e => set({ source: e.target.value })} /></Field>
          <label className="flex min-h-11 items-center gap-3 text-sm font-bold"><input type="checkbox" className="size-5 shrink-0" checked={draft.rights} onChange={e => set({ rights: e.target.checked })} />Маємо право використати це зображення</label></>}
      <Field label="Чому так краще"><input className={field} required maxLength={500} value={draft.why} onChange={e => set({ why: e.target.value })} /></Field>
      <div className="flex flex-wrap gap-3">{!newer && <button className={mainButton} disabled={saving || !full}>{saving ? "Зберігаємо…" : "Зберегти варіант"}</button>}<button type="button" className={button} disabled={saving} onClick={() => setSlot(null)}>Скасувати</button></div>
    </form>}
  </section>;
}

/** Like a video in the phone's list: a small cover and two lines of the title. */
function Preview({ videoId, name, title, cover }: { videoId: string; name: string; title: string; cover?: string }) {
  return <figure className="min-w-0"><figcaption className="mb-1 text-[13px] font-bold text-p-muted">{name}</figcaption>
    <div className="flex max-w-[360px] flex-wrap gap-3 rounded-xl border border-p-line bg-p-bg p-2">
      {cover ? <p className="aspect-video w-[140px] max-w-full overflow-hidden rounded-lg border border-dashed border-p-muted p-1 text-[11px] leading-tight">{cover}</p>
        // eslint-disable-next-line @next/next/no-img-element -- YouTube's own small cover, shown as it is
        : <img src={`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`} alt="Обкладинка на YouTube" width={140} height={79} className="aspect-video w-[140px] max-w-full rounded-lg bg-p-line object-cover" loading="lazy" referrerPolicy="no-referrer" />}
      <p className="line-clamp-2 min-w-0 flex-[1_1_120px] self-start text-sm font-bold break-words">{title}</p>
    </div></figure>;
}
