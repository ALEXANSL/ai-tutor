"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectionView, Digest, Kind, Period, Reports as Data, Run, Task } from "@/lib/youtube-growth/contracts";
import { CHANNEL_NAME, dayName } from "@/lib/youtube-growth/view";
import { ask } from "../api";
import { METRIC_NAME, cellOf, show } from "../dashboard/cells";
import type { LinkTo } from "../dashboard/Videos";
import { STATUS } from "../editorial/words";
import { Field, Note, button, card, field, mainButton } from "../ui";
import { useOverview } from "../useOverview";
import { CostTable, money } from "./Costs";

const GAP = { costs: "витрати", decisions: "рішення", topics: "теми" } as const;
const weekName = (w: Period) => `${dayName(w.from)} – ${dayName(w.to)}`;
const jump = "inline-flex min-h-11 items-center font-bold break-words text-p-primary";

/** One report a week for this channel. It stays in the app: nothing is sent to anyone. */
export function Reports({ kind, connection, when, link }: { kind: Kind; connection: ConnectionView; when: (iso: string) => string; link: LinkTo }) {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(""), [week, setWeek] = useState(""), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null), status = useRef<HTMLDivElement>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    const a = await ask<Data>(`${kind}/digests`, { signal }).catch(() => null);
    if (!a || signal?.aborted) return;
    if (a.ok) { setData(a.data); setError(""); } else setError(a.message);
  }, [kind]);
  useEffect(() => { const c = new AbortController(); void Promise.resolve().then(() => load(c.signal)); return () => c.abort(); }, [load]);
  if (error && !data) return <Note tone="bad" title="Звіти не прочиталися" action={<button type="button" className={button} onClick={() => void load()}>Спробувати ще раз</button>}>{error}</Note>;
  if (!data) return <p role="status" aria-busy="true">Завантажуємо звіти…</p>;
  const weeks = [data.week, ...data.digests.map(d => d.week).filter(w => w.from !== data.week.from)], chosen = weeks.find(w => w.from === week) ?? data.week, digest = data.digests.find(d => d.week.from === chosen.from);
  async function make() {
    setBusy(true); setSaid(null);
    const a = await ask<Digest>(`${kind}/digests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: chosen.from }) });
    setBusy(false);
    if (a.ok) { setData(d => d && { ...d, digests: [a.data, ...d.digests.filter(x => x.id !== a.data.id)].sort((x, y) => y.week.from.localeCompare(x.week.from)) }); setSaid({ ok: true, text: !digest ? "Звіт готовий." : a.data.revision > digest.revision ? "Звіт доповнено новими даними." : "Нічого нового не з’явилося." }); } else setSaid({ ok: false, text: a.message });
    requestAnimationFrame(() => status.current?.focus());
  }
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] items-end gap-3">
      <Field label="Тиждень"><select className={field} value={chosen.from} onChange={e => { setWeek(e.target.value); setSaid(null); }}>{weeks.map(w => <option key={w.from} value={w.from}>{weekName(w)}</option>)}</select></Field>
      <button type="button" className={digest ? button : mainButton} disabled={busy} onClick={() => void make()}>{busy ? "Збираємо…" : digest ? "Оновити звіт" : "Зібрати звіт"}</button></div>
    <div ref={status} tabIndex={-1} role="status" className="outline-none">{said && <Note tone={said.ok ? "ok" : "bad"} title={said.ok ? "Готово" : "Не вдалося"}>{said.text}</Note>}</div>
    <h2 className="text-xl font-bold break-words">{CHANNEL_NAME[kind]}: тиждень {weekName(chosen)}</h2>
    <Numbers key={chosen.from} kind={kind} week={chosen} connection={connection} when={when} link={link} />
    {digest ? <Body d={digest} when={when} link={link} /> : <p className={`${card} text-sm`}>Звіту за цей тиждень ще немає. Він збирається сам щоночі, або натисни кнопку вище.</p>}
    <History runs={data.runs} when={when} />
  </div>;
}

function Numbers({ kind, week, connection, when, link }: { kind: Kind; week: Period; connection: ConnectionView; when: (iso: string) => string; link: LinkTo }) {
  const connected = connection.state === "connected", { current } = useOverview(kind, connected ? week : null, connection.version ?? "");
  const summary = current.state === "ok" ? current.data.sections.summary : null;
  return <section className={`${card} grid grid-cols-1 gap-3`}><h3 className="text-lg font-bold">Що показав YouTube</h3>
    {!connected ? <p className="text-sm">Аналітику каналу не підключено, тому чисел YouTube тут немає.</p>
      : current.state === "loading" ? <p role="status">Отримуємо дані…</p>
        : current.state === "failed" || summary?.state !== "ok" ? <p className="text-sm">⚠ Чисел зараз немає. {current.state === "failed" ? current.error.message : summary?.state === "failed" ? summary.error.message : ""}</p>
          : <><dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,130px),1fr))] gap-3">{(["views", "minutesWatched", "subscribersGained"] as const).map(m => <div key={m}><dt className="text-[13px] font-bold text-p-muted">{METRIC_NAME[m]}</dt><dd className="text-[22px] font-bold tabular-nums">{show(m, cellOf(summary.report, summary.report.rows[0], m)?.value ?? null)}</dd></div>)}</dl>
            {current.meta.completeness !== "complete" && <p className="text-sm"><b>⚠ Дані неповні.</b> Google ще не віддав усіх днів цього тижня.</p>}
            <p className="text-[13px] text-p-muted">Джерело: YouTube Analytics, отримано {when(current.meta.fetchedAt)}. Ці числа у звіті не зберігаються.</p></>}
    <p><a {...link({ tab: "overview", video: "", topic: "", span: "own", from: week.from, to: week.to })} className={jump}>Відкрити огляд за цей тиждень</a></p>
  </section>;
}

function Body({ d, when, link }: { d: Digest; when: (iso: string) => string; link: LinkTo }) {
  const c = d.content, last = d.revisions.at(-1)!, to = (t: Pick<Task, "type" | "id"> & { videoId?: string }) => link(t.type === "decision" ? { tab: "decisions", video: t.videoId!, topic: "" } : { tab: "topics", video: "", topic: t.id });
  const item = (t: Task) => <li key={t.id} className="border-b border-p-line pb-2 text-sm last:border-0"><a {...to(t)} className={jump}>{t.title}</a><span className="block">{t.type === "decision" ? `Рішення · ${STATUS[t.status]}` : t.status === "draft" ? "Тема уроку · Чернетка" : "Тема · Відкладено"}</span><span className="block text-p-muted">{t.owner}, до {dayName(t.due)}</span></li>;
  return <>
    {c.gaps.length > 0 && <Note tone="warn" title="Звіт неповний">Не прочиталося: {c.gaps.map(g => GAP[g]).join(", ")}. Натисни «Оновити звіт» трохи пізніше.</Note>}
    <section className={`${card} break-words`}><h3 className="mb-2 text-lg font-bold">Зробити найперше</h3>{c.priorities.length ? <ol className="grid grid-cols-1 gap-3">{c.priorities.map(item)}</ol> : <p className="text-sm">Термінових справ немає.</p>}</section>
    {c.next.length > 0 && <section className={`${card} break-words`}><h3 className="mb-2 text-lg font-bold">Наступні перевірки</h3><ul className="grid grid-cols-1 gap-3">{c.next.map(item)}</ul></section>}
    {c.decided.length > 0 && <section className={`${card} break-words`}><h3 className="mb-2 text-lg font-bold">Рішення за тиждень</h3><ul>{c.decided.map(a => <li key={a.id} className="text-sm"><a {...to({ ...a, type: "decision" })} className={jump}>{a.title}</a><span className="block">{STATUS[a.status]}</span></li>)}</ul></section>}
    {c.costs && <section className={`${card} grid grid-cols-1 gap-3 break-words`}><h3 className="text-lg font-bold">Витрати на відео за тиждень</h3><CostTable cost={c.costs.cost} />
      {c.costs.works.length > 0 && <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-bold">На які уроки: {c.costs.works.length}</summary><table className="w-full text-sm"><caption className="sr-only">Витрати за уроками</caption><tbody>{c.costs.works.map(w => <tr key={w.id} className="border-t border-p-line"><th scope="row" className="py-2 pr-3 text-left font-normal">{w.title || "Без назви"}{w.shared && " (спільна підготовка курсу)"}{w.cost.unknown > 0 && <b> ⚠ неповна</b>}</th><td className="py-2 text-right tabular-nums">{money(w.cost.total)}</td></tr>)}</tbody></table></details>}</section>}
    <p className="text-[13px] text-p-muted">Зібрано {when(last.at)}{last.by === "schedule" ? " автоматично" : ""}, випуск {d.revision}. Тиждень від понеділка до неділі за часом YouTube (Каліфорнія). Звіт лишається в застосунку й нікому не надсилається.</p>
  </>;
}

const DIGEST: Record<Run["digest"], string> = { made: "звіт зібрано", present: "звіт уже був", failed: "⚠ звіт не зібрався" };
function History({ runs, when }: { runs: Run[]; when: (iso: string) => string }) {
  return <details className={card}><summary className="min-h-11 cursor-pointer py-2 font-bold">Нічні запуски</summary>
    {runs.length ? <ul className="grid gap-2 text-sm">{runs.map(r => <li key={r.at}>{when(r.at)}: {r.cleanup === "ok" ? "прострочені дані стерто" : "⚠ очищення не вдалося"}, {DIGEST[r.digest]}</li>)}</ul> : <p className="text-sm">Ще не було жодного запуску з цим розділом. Перший буде вночі.</p>}</details>;
}
