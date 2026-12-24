"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_IMPORT_BYTES, MAX_IMPORT_FILES, type ImportList, type ImportPreview, type ImportReceipt, type Kind } from "@/lib/youtube-growth/contracts";
import { CHANNEL_NAME, dayName, number } from "@/lib/youtube-growth/view";
import { Field, Note, button, card, field, mainButton } from "../ui";
import { ask } from "../api";
import { StudioSet } from "./StudioSet";
import { LEVEL, ROLE, problemText } from "./words";

const EMPTY = { from: "", to: "", manualMatch: false };
type Ready = Extract<ImportPreview, { state: "ready" }>;
const range = (p: { from: string; to: string }) => `${dayName(p.from)} – ${dayName(p.to)} ${p.to.slice(0, 4)}`;

/** Choose files, see what is in them, confirm. Nothing on screen says "done" before the server has said it. */
export function StudioFiles({ kind, canManage, when }: { kind: Kind; canManage: boolean; when: (iso: string) => string }) {
  const [list, setList] = useState<ImportList | null>(null), [listError, setListError] = useState("");
  const [files, setFiles] = useState<File[]>([]), [answers, setAnswers] = useState(EMPTY);
  const [preview, setPreview] = useState<ImportPreview | null>(null), [receipt, setReceipt] = useState<{ text: string } | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState<"" | "read" | "save">(""), [shown, setShown] = useState("");
  const input = useRef<HTMLInputElement>(null), result = useRef<HTMLDivElement>(null), running = useRef<AbortController | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const answer = await ask<ImportList>(`${kind}/imports`, { signal });
      if (answer.ok) { setList(answer.data); setListError(""); } else setListError(answer.message);
    } catch { /* the panel was closed */ }
  }, [kind]);
  useEffect(() => { const c = new AbortController(); void Promise.resolve().then(() => load(c.signal)); return () => { c.abort(); running.current?.abort(); }; }, [load]);
  // What came out is read first, also by a screen reader.
  useEffect(() => { if (preview || receipt || error) result.current?.focus(); }, [preview, receipt, error]);

  function choose(next: File[]) {
    running.current?.abort(); setBusy(""); setFiles(next); setAnswers(EMPTY); setPreview(null); setReceipt(null);
    setError(next.length > MAX_IMPORT_FILES ? `Забагато файлів: можна до ${MAX_IMPORT_FILES}.` : next.reduce((n, f) => n + f.size, 0) > MAX_IMPORT_BYTES ? "Файли завеликі: разом можна до 4 МБ." : "");
  }
  const reset = () => { if (input.current) input.current.value = ""; choose([]); };

  async function read() {
    const mine = running.current = new AbortController(), form = new FormData();
    for (const f of files) form.append("file", f);
    if (answers.from || answers.to) { form.append("from", answers.from); form.append("to", answers.to); }
    if (answers.manualMatch) form.append("manualMatch", "1");
    setBusy("read"); setError(""); setReceipt(null);
    try {
      const answer = await ask<ImportPreview>(`${kind}/imports/preview`, { method: "POST", body: form, signal: mine.signal });
      if (!answer.ok) { setPreview(null); setError(answer.message); }
      else {
        setPreview(answer.data);
        const { data } = answer;
        if (data.state === "question" && data.suggested && !answers.from) setAnswers(a => ({ ...a, ...data.suggested! }));
      }
      setBusy("");
    } catch { /* other files were chosen meanwhile */ }
  }
  async function save(p: Ready) {
    setBusy("save"); setError("");
    const answer = await ask<ImportReceipt>(`${kind}/imports/commit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ batchId: p.batchId, expected: p.expected }) }).catch(() => ({ ok: false as const, message: "Немає зв’язку із застосунком." }));
    setBusy("");
    if (!answer.ok) { setPreview(null); setError(`${answer.message} Перевір список нижче: якщо набору там немає, прочитай файли ще раз.`); void load(); return; }
    reset();
    setReceipt({ text: answer.data.result === "unchanged" ? "Ці самі файли вже збережено, нічого не змінилося." : `Збережено дані за ${range(p.period)}. ${p.expected ? "Попередню версію замінено." : ""}` });
    void load();
  }

  const question = preview?.state === "question" ? preview : null, summary = preview && "summary" in preview ? preview.summary : null;
  const answered = !question || ((!question.needs.includes("period") || (answers.from && answers.to && answers.from <= answers.to)) && (!question.needs.includes("channel") || answers.manualMatch));
  return <section className={`${card} grid grid-cols-1 gap-4`}>
    <div><h2 className="text-lg font-bold">Файли зі Studio</h2>
      <p className="mt-1 text-sm text-p-muted">Запасний шлях, коли Google недоступний, і єдиний, де зараз є покази й CTR обкладинок. Ці числа лежать окремо й не змішуються з наживо прочитаними.</p></div>
    {canManage ? <>
      <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3 font-bold text-p-primary">Як отримати файл</summary>
        <ol className="grid list-decimal gap-1 pl-5"><li>Відкрий YouTube Studio, канал «{CHANNEL_NAME[kind]}».</li><li>«Аналітика», потім «Розширений режим».</li><li>Вибери дати, а внизу вкладку «Контент».</li><li>Стрілка вниз угорі праворуч, потім CSV. Завантажиться ZIP, розпаковувати його не треба.</li></ol></details>
      <Field label="ZIP або CSV зі Studio"><input ref={input} type="file" multiple accept=".zip,.csv" disabled={busy === "save"} className={`${field} py-2`} onChange={e => choose([...e.target.files ?? []])} /></Field>
      <div ref={result} tabIndex={-1} aria-live="polite" className="grid grid-cols-1 gap-4 outline-none">
        {receipt && <Note tone="ok" title="Готово">{receipt.text}</Note>}
        {error && <Note tone="bad" title="Не вдалося">{error}</Note>}
        {preview?.state === "rejected" && <Note tone="bad" title="Файли не прийнято, нічого не збережено"><span className="grid grid-cols-1 gap-1">{preview.problems.map((p, i) => <span key={i} className="break-words">{problemText(p)}</span>)}</span></Note>}
        {preview?.state === "unchanged" && <Note title="Ці файли вже збережено">Дані за {range(preview.period)} збережено {when(preview.importedAt)}. Нічого не змінилося.</Note>}
        {summary && <Contents summary={summary} />}
        {question && <div className="grid grid-cols-1 gap-3">
          {question.needs.includes("period") && <><Note tone="warn" title="За які дати цей звіт?">{question.summary.lastDay ? `У файлах є дні ${range({ from: question.summary.firstDay!, to: question.summary.lastDay })}. Вкажи дати, які були вибрані в Studio: вони можуть бути ширшими.` : "У файлах цього не написано. Вкажи дати, які були вибрані в Studio."}</Note>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,160px),1fr))] gap-3">{(["from", "to"] as const).map(end => <Field key={end} label={end === "from" ? "Від" : "До"}><input type="date" className={field} value={answers[end]} onChange={e => setAnswers({ ...answers, [end]: e.target.value })} /></Field>)}</div></>}
          {question.needs.includes("channel") && <><Note tone="warn" title="Не видно, чий це канал">Серед цих відео немає жодного, яке викладав застосунок. Перевір, що файли саме з каналу «{CHANNEL_NAME[kind]}».</Note>
            <label className="flex min-h-11 items-center gap-3 text-sm font-bold"><input type="checkbox" className="size-5" checked={answers.manualMatch} onChange={e => setAnswers({ ...answers, manualMatch: e.target.checked })} />Так, це «{CHANNEL_NAME[kind]}»</label></>}
        </div>}
        {preview?.state === "ready" && <Confirm p={preview} kind={kind} />}
      </div>
      <div className="flex flex-wrap gap-3">
        {preview?.state === "ready" ? <button type="button" className={mainButton} disabled={!!busy} onClick={() => void save(preview)}>{busy === "save" ? "Зберігаємо…" : preview.expected ? "Замінити" : "Зберегти"}</button>
          : preview?.state !== "unchanged" && preview?.state !== "rejected" && files.length > 0 && <button type="button" className={mainButton} disabled={!!busy || !answered || files.length > MAX_IMPORT_FILES || files.reduce((n, f) => n + f.size, 0) > MAX_IMPORT_BYTES} onClick={() => void read()}>{busy === "read" ? "Читаємо…" : question ? "Продовжити" : "Перевірити файли"}</button>}
        {files.length > 0 && <button type="button" className={button} disabled={busy === "save"} onClick={reset}>Скасувати</button>}
      </div>
    </> : <p className="text-sm">Додати файли можна, увійшовши своїм акаунтом Google, не з режиму тата.</p>}
    <div className="grid grid-cols-1 gap-2 border-t border-p-line pt-3"><h3 className="font-bold">Збережене</h3>
      {listError ? <Note tone="warn" title="Список недоступний" action={<button type="button" className={button} onClick={() => void load()}>Спробувати ще раз</button>}>{listError}</Note>
        : !list ? <p role="status" className="text-sm">Завантажуємо…</p> : !list.length ? <p className="text-sm text-p-muted">Ще нічого немає.</p>
          : <ul className="grid grid-cols-1 gap-2">{list.map(s => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 text-sm"><span><b>{range(s.period)}</b><br /><span className="text-p-muted">збережено {when(s.importedAt)}{s.revision > 1 && `, версія ${s.revision}`}</span></span>
            <button type="button" className={button} aria-expanded={shown === s.id} onClick={() => setShown(shown === s.id ? "" : s.id)}>{shown === s.id ? "Сховати" : "Показати"}</button></li>)}</ul>}
      {shown && list?.some(s => s.id === shown) && <StudioSet key={shown} kind={kind} id={shown} />}</div>
  </section>;
}

function Contents({ summary: s }: { summary: Extract<ImportPreview, { state: "ready" }>["summary"] }) {
  const { total, videos, days } = s.views, levels = [["Підсумок каналу", total], ["Разом за відео", videos], ["Разом за днями", days]] as const;
  const differ = new Set([total, videos, days].filter(v => v !== null)).size > 1, unknown = s.files.flatMap(f => f.unknownColumns);
  return <div className="grid grid-cols-1 gap-3 rounded-xl border border-p-line p-3 text-sm">
    <h3 className="font-bold">Що у файлах</h3>
    <ul className="grid grid-cols-1 gap-1">{s.files.map(f => <li key={f.name} className="break-words">{f.name}: {ROLE[f.role]}, рядків: {f.rows}</li>)}</ul>
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,140px),1fr))] gap-3">{levels.map(([name, v]) => <div key={name}><dt className="text-[13px] text-p-muted">{name}, перегляди</dt><dd className="text-xl font-bold tabular-nums">{v === null ? "—" : number(v)}</dd></div>)}</dl>
    {differ && <p className="text-p-muted">Числа різняться, і це нормально: Studio рахує в підсумку й ті відео, яких немає в списку. Ми зберігаємо кожне окремо.</p>}
    <p>Відео: {s.videos}, з них викладав застосунок: {s.knownVideos}.{s.lastDay && ` Дані є до ${dayName(s.lastDay)} включно.`}</p>
    {s.unknownVideos.length > 0 && <details><summary className="min-h-11 cursor-pointer py-3 font-bold text-p-primary">Відео, яких застосунок не викладав ({s.videos - s.knownVideos})</summary><ul className="grid list-disc gap-1 pl-5">{s.unknownVideos.map(v => <li key={v.videoId} className="break-words">{v.title || v.videoId}</li>)}</ul>{s.videos - s.knownVideos > s.unknownVideos.length && <p className="mt-1 text-p-muted">Тут перші {s.unknownVideos.length}.</p>}</details>}
    {unknown.length > 0 && <Note tone="warn" title="Незнайомі стовпці пропущено">{unknown.join(", ")}</Note>}
  </div>;
}

function Confirm({ p, kind }: { p: Ready; kind: Kind }) {
  return <Note tone={p.complete && !p.expected && !p.manualMatch ? "info" : "warn"} title={p.expected ? "Замінити збережене?" : "Зберегти ці дані?"}><span className="grid grid-cols-1 gap-1">
    <span>Канал: {CHANNEL_NAME[kind]}{p.manualMatch && " (підтверджено вручну)"}. Дати: {range(p.period)}.</span>
    {!p.complete && <span>Дані неповні: є лише {range(p.coverage)}{p.coverage.missingDays.length > 0 && `, усередині бракує днів: ${p.coverage.missingDays.length}`}. Підсумки буде позначено як неповні.</span>}
    {p.cut && <span>Studio вивантажує до 500 відео, тож це, мабуть, не весь список.</span>}
    {p.expected > 0 && <span>За ці дати вже є версія {p.expected}. {p.changes.length ? `Зміниться: ${p.changes.map(c => `${LEVEL[c.profile]} (змінено ${c.changed}, додано ${c.added}, зникло ${c.removed})`).join("; ")}.` : "Числа ті самі."}</span>}
  </span></Note>;
}
