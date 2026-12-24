"use client";
import Link from "next/link";
import { HomeworkVisual, HomeworkDataTable } from "./HomeworkVisual";
import { useEffect, useRef, useState } from "react";
import { homeworkSteps, type HomeworkFormat, type HomeworkIntent, type HomeworkView } from "@/lib/homework";
import { openSteps, type HomeworkGate } from "@/lib/lesson-hub/rules";
import { ListenButton } from "./ListenButton";
import type { VoiceTarget } from "@/lib/voice";
import { LessonText } from "@/components/shared/LessonText";
interface Props { /** The paid explanation, check and example are offered. */ help: boolean; /** The parent's rules for a finished work; the server checks them again. */ gate?: HomeworkGate; target: VoiceTarget; lessonTitle: string; backHref: string; pages: number[]; initial: HomeworkView[]; initialId?: string; initialQuestion?: string; assignmentId?: string;
  /** The current school conditions, by assignment, of every work on this page. */
  assignments?: Record<string, { text: string; prompt: string }>; }
/** One form, one current action: each mode has its own words. */
const MODES: Record<HomeworkIntent, { choice: string; label: string; submit: string; hint: string; preset: string }> = {
  explain: { choice: "Поясни ще", label: "Що ще незрозуміло?", submit: "Поясни", hint: "Наприклад: не розумію другий крок…", preset: "" },
  check: { choice: "Перевір мою спробу", label: "Моя спроба", submit: "Перевірити", hint: "Напиши свою відповідь або хоча б початок. Можна додати фото із зошита.", preset: "" },
  example: { choice: "Схожий приклад", label: "Який приклад показати?", submit: "Показати приклад", hint: "", preset: "Покажи схожий приклад з іншими даними й розбери його." },
  make: { choice: "Підготувати роботу", label: "Що підготувати?", submit: "Підготувати", hint: "Наприклад: презентація на 7 слайдів, або додай ще один приклад…", preset: "Підготуй готову роботу за цією умовою." },
};
const TURN: Record<HomeworkIntent, string> = { explain: "Прохання пояснити", check: "Моя спроба", example: "Схожий приклад", make: "Твій запит" };
const CHOICES: HomeworkIntent[] = ["check", "explain", "example", "make"];
/** After the explanation the child tries; after a finished work the next request is about that work. */
function nextMode(item: HomeworkView | null): HomeworkIntent { const last = item?.work.turns.at(-1); return !item ? "explain" : !last || (last.intent ?? "make") === "make" ? "make" : "check"; }
export function HomeworkWorkspace({ help, gate = {}, target, lessonTitle, backHref, pages, initial, initialId, initialQuestion = "", assignmentId, assignments = {} }: Props) {
  const [works, setWorks] = useState(initial);
  const [current, setCurrent] = useState<HomeworkView | null>(initial.find(item => item.id === initialId) ?? null);
  const [question, setQuestion] = useState(initialQuestion);
  const [mode, setMode] = useState<HomeworkIntent>(help ? nextMode(current) : "make");
  // The assignment the next new work belongs to.
  const [draftAssignment, setDraftAssignment] = useState(assignmentId);
  const [format, setFormat] = useState<HomeworkFormat>(current?.work.format ?? "chat");
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("");
  const [downloading, setDownloading] = useState(false);
  const activeId = useRef(current?.id ?? "");
  const draftId = useRef("");
  const request = useRef({ signature: "", id: "" });
  const locked = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  function remember(item: HomeworkView) {
    setWorks(previous => [item, ...previous.filter(value => value.id !== item.id)]);
    if (activeId.current === item.id) setCurrent(previous => !previous || item.work.revision >= previous.work.revision ? item : previous);
  }
  async function refresh(id: string) {
    try {
      const response = await fetch(`/api/homework?id=${encodeURIComponent(id)}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const result = await response.json() as HomeworkView;
      if (mounted.current && activeId.current === id) { remember(result); setConnection(""); }
    } catch { if (mounted.current && activeId.current === id) setConnection("Зв’язок перервано. Робота може готуватися далі. Онови стан перед повторним запитом."); }
  }
  useEffect(() => {
    if (current?.work.state !== "running") return;
    const id = current.id; const timer = window.setInterval(() => { void refresh(id); }, 2500);
    return () => window.clearInterval(timer);
    // Only identity/state controls this timer; revision updates must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, current?.work.state]);
  function choose(next: HomeworkIntent) {
    // A preset is only a suggestion: the child's own words are never replaced.
    if (!question.trim() || Object.values(MODES).some(item => item.preset && item.preset === question)) setQuestion(MODES[next].preset);
    setMode(next); setError("");
  }
  function navigateWork(item: HomeworkView | null, assignment = assignmentId) {
    if (locked.current) return;
    activeId.current = item?.id ?? ""; draftId.current = ""; request.current = { signature: "", id: "" };
    setCurrent(item); setMode(help ? nextMode(item) : "make"); setDraftAssignment(assignment); setQuestion(""); setFiles([]); setSelectedPages([]); setError(""); setConnection(""); setFormat(item?.work.format ?? "chat");
    if (fileInput.current) fileInput.current.value = "";
    const url = new URL(window.location.href); if (item) url.searchParams.set("work", item.id); else url.searchParams.delete("work"); window.history.replaceState(null, "", url);
    if (item) void refresh(item.id);
  }
  async function send() {
    // A photo alone is enough: the words for it are ours.
    const asked = question.trim() || (files.length ? current ? mode === "check" ? "Моя спроба у вкладенні." : "Дивись вкладення." : "Умова завдання у вкладенні." : "");
    if (locked.current || !asked || current?.work.state === "running") return;
    if (files.length > 3 || files.reduce((sum, file) => sum + file.size, 0) > 3 * 1024 * 1024) { setError("Додай до трьох файлів загальним розміром до 3 МБ."); return; }
    locked.current = true; setPending(true); setError("");
    const id = current?.id ?? (draftId.current ||= crypto.randomUUID()); activeId.current = id;
    const signature = JSON.stringify([id, mode, asked, format, selectedPages, files.map(file => [file.name, file.size, file.lastModified])]);
    if (request.current.signature !== signature) request.current = { signature, id: crypto.randomUUID() };
    const data = new FormData(); data.set("command", JSON.stringify({ id, requestId: request.current.id, revision: current?.work.revision ?? 0, question: asked, intent: mode, format, pages: selectedPages, target, ...(current?.work.assignmentId || draftAssignment ? { assignmentId: current?.work.assignmentId ?? draftAssignment } : {}) }));
    files.forEach(file => data.append("files", file));
    try {
      const response = await fetch("/api/homework", { method: "POST", body: data }); const body = await response.json();
      if (!response.ok) throw new Error(body.message || "Не вдалося надіслати запит.");
      if (!mounted.current) return;
      request.current = { signature: "", id: "" }; // A confirmed operation is complete; the same words may be a new intentional turn.
      remember(body as HomeworkView); setMode(help ? nextMode(body as HomeworkView) : "make"); setQuestion(""); setFiles([]); if (fileInput.current) fileInput.current.value = "";
      const url = new URL(window.location.href); url.searchParams.set("work", id); window.history.replaceState(null, "", url);
    } catch (reason) { if (mounted.current) setError(`${reason instanceof Error ? reason.message : "Не вдалося підтвердити надсилання."} Запит залишився у полі. Повтор того самого запиту не створить дубль.`); }
    finally { locked.current = false; if (mounted.current) setPending(false); }
  }
  async function download(kind: "docx" | "pptx") {
    if (!current || downloading) return;
    setDownloading(true); setError("");
    try {
      const response = await fetch(`/api/homework/export?id=${current.id}&format=${kind}`, { cache: "no-store" });
      if (!response.ok) throw new Error((await response.json()).message);
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url;
      const encoded = response.headers.get("Content-Disposition")?.split("filename*=UTF-8''")[1]; link.download = encoded ? decodeURIComponent(encoded) : `homework.${kind}`;
      document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Не вдалося завантажити файл."); }
    finally { setDownloading(false); }
  }
  const busy = pending || current?.work.state === "running";
  const artifact = current?.work.result?.artifact;
  const steps = homeworkSteps(current?.work);
  const before = mode === "make" ? openSteps(gate, current?.work) : [];
  const path = [["Умова", steps.condition], ["Пояснення", steps.explained], ["Моя спроба", steps.tried], ["Готова робота", steps.made]] as const;
  // The school changed the condition after this work was started: the work stays as it is, a new one starts from the new text.
  const assignment = current?.work.assignmentId ? assignments[current.work.assignmentId] : undefined, started = current?.work.assignmentText;
  const updated = assignment && started !== undefined && started.trim() !== assignment.text.trim() ? { before: started, now: assignment.text } : null;
  return <main className="mx-auto max-w-5xl space-y-6 px-4 pb-32 pt-20 md:px-6">
    <nav className="flex flex-wrap gap-2"><Link href={backHref} className="inline-flex min-h-12 items-center rounded-full border border-line bg-surface px-4 text-[17px] font-bold">← До уроку</Link><Link href="/today" className="inline-flex min-h-12 items-center rounded-full border border-line bg-surface px-4 text-[17px] font-bold">⌂ На головну</Link></nav>
    <header><p className="font-bold text-muted">{lessonTitle}</p><h1 className="mt-2 text-3xl font-extrabold">Домашня робота</h1>
      {help && <ol aria-label="Кроки роботи" className="mt-4 flex flex-wrap gap-2">{path.map(([name, done], index) => <li key={name} className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 font-bold ${done ? "border-secondary bg-secondary/15" : "border-line bg-surface text-muted"}`}><span aria-hidden="true">{done ? "✓" : index + 1}</span>{name}{done && <span className="sr-only"> готово</span>}</li>)}</ol>}</header>
    {updated && <section aria-label="Умову оновлено" className="space-y-3 rounded-2xl border-2 border-sun bg-sun/20 p-4"><h2 className="font-extrabold">У школі оновили умову</h2><p>Ця робота і пояснення зроблені за попередньою умовою. Вона збережеться, а за новою можна почати окрему.</p>
      <div className="grid gap-3 sm:grid-cols-2"><div className="min-w-0"><h3 className="font-bold">Було</h3><p className="whitespace-pre-wrap break-words">{updated.before || "Без тексту"}</p></div><div className="min-w-0"><h3 className="font-bold">Стало</h3><p className="whitespace-pre-wrap break-words">{updated.now || "Без тексту"}</p></div></div>
      {updated.now && <button type="button" disabled={busy} onClick={() => { navigateWork(null, current!.work.assignmentId); setQuestion(assignment!.prompt); }} className="min-h-12 rounded-full bg-primary px-5 font-bold text-white disabled:opacity-50">Почати за новою умовою</button>}</section>}
    {current && (current.work.state !== "ready" || current.work.result?.quality?.status === "draft" || connection) && <section aria-label="Стан роботи" aria-live="polite" className="rounded-2xl border border-line bg-surface p-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="flex items-center gap-2 font-bold">{current.work.state === "running" && <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />}{current.work.state === "running" ? "Репетитор готує відповідь…" : current.work.state === "failed" ? "Запит не завершено" : current.work.result?.quality?.status === "draft" ? "Підготовлено чернетку" : "Відповідь готова"}</p><button type="button" onClick={() => { void refresh(current.id); }} className="min-h-12 rounded-xl border border-line px-3 text-[17px] font-bold">Оновити стан</button></div>{current.work.state === "running" && <p className="mt-2 text-[17px] text-muted">Роботу збережено. Можеш повернутися пізніше — відповідь з’явиться тут.</p>}{current.work.error && <p role="alert" className="mt-2 text-[17px] text-danger">{current.work.error}</p>}{connection && <p role="status" className="mt-2 text-[17px] text-danger">{connection}</p>}</section>}
    {current?.work.turns.length ? <section aria-label="Діалог про завдання" className="space-y-4">{current.work.turns.map(turn => <article key={turn.requestId} className="min-w-0 rounded-2xl border border-line bg-surface p-4 md:p-5"><p className="text-[17px] font-bold text-muted">{TURN[turn.intent ?? "make"]}</p><p className="mt-2 whitespace-pre-wrap break-words">{turn.question}</p>{(turn.pages.length > 0 || turn.files.length > 0) && <p className="mt-2 break-words text-base text-muted">{turn.pages.length ? `Сторінки: ${turn.pages.join(", ")}. ` : ""}{turn.files.join(", ")}</p>}{turn.answer && <div className="mt-4 border-t border-line pt-4"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-[17px] font-bold text-muted">Репетитор</p><ListenButton text={turn.answer} /></div><LessonText text={turn.answer} reflow /></div>}</article>)}</section> : null}
    {artifact && <section aria-label="Готова робота" className="min-w-0 rounded-2xl border-2 border-secondary bg-surface p-4 md:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="break-words text-xl font-extrabold">{artifact.title}</h2><div className="flex flex-wrap gap-2">{artifact.sections.length > 0 && <button disabled={downloading} onClick={() => { void download("docx"); }} className="min-h-12 rounded-full bg-primary px-4 text-[17px] font-bold text-white disabled:opacity-50">Завантажити Word</button>}{artifact.slides.length > 0 && <button disabled={downloading} onClick={() => { void download("pptx"); }} className="min-h-12 rounded-full bg-primary px-4 text-[17px] font-bold text-white disabled:opacity-50">Завантажити PowerPoint</button>}</div></div>{current?.work.state === "running" && <p className="mt-2 text-[17px] text-muted">Це попередня збережена версія. Нова відповідь ще готується.</p>}{current?.work.result?.quality?.status === "draft" && <div role="status" className="mt-3 rounded-xl border border-primary p-3"><strong>Чернетка — потрібне доповнення</strong><ul className="mt-2 list-disc pl-5 text-[17px]">{current.work.result.quality.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul></div>}{!current?.work.result?.quality && <p className="mt-3 text-[17px] text-muted">Збережена робота старого формату. Її можна розширити й додати схеми новим запитом.</p>}<button type="button" disabled={busy} onClick={() => { setQuestion("Доопрацюй попередню роботу до повноцінного результату: розкрий тему, додай конкретні пояснення й приклади, висновки та доречні схеми або таблиці. Для презентації підготуй змістовні нотатки для виступу. Збережи правильні факти й вимоги попереднього завдання."); setMode("make"); setFormat(current?.work.format ?? "docx"); }} className="mt-3 min-h-12 rounded-xl border border-line px-4 text-[17px] font-bold">Покращити цю роботу</button>{artifact.subtitle && <p className="mt-2 break-words text-muted">{artifact.subtitle}</p>}<div className="mt-5 max-h-[65vh] space-y-5 overflow-y-auto overscroll-contain pr-2">{artifact.sections.map((section, index) => <div key={index}><h3 className="mb-2 text-lg font-extrabold">{section.heading}</h3>{section.paragraphs.map((text, i) => <p key={i} className="mb-3 whitespace-pre-wrap break-words leading-relaxed">{text}</p>)}{section.tables?.map((table, i) => <HomeworkDataTable key={i} table={table} />)}{section.visuals?.map((visual, i) => <HomeworkVisual key={i} visual={visual} />)}</div>)}{artifact.slides.map((slide, index) => <div key={index} className="rounded-xl border border-line bg-surface-alt p-4"><p className="text-base font-bold text-muted">Слайд {index + 1}</p><h3 className="mt-1 break-words text-lg font-extrabold">{slide.title}</h3><ul className="mt-3 list-disc space-y-2 pl-5">{slide.bullets.map((bullet, i) => <li key={i} className="break-words">{bullet}</li>)}</ul>{slide.table && <HomeworkDataTable table={slide.table} />}{slide.visual && <HomeworkVisual visual={slide.visual} />}{slide.notes && <details className="mt-3 text-[17px]"><summary className="cursor-pointer font-bold">Нотатки для виступу</summary><p className="mt-2 whitespace-pre-wrap break-words text-muted">{slide.notes}</p></details>}</div>)}</div>{artifact.studyTips.length > 0 && <details className="mt-5 rounded-xl border border-line p-3"><summary className="cursor-pointer font-bold">Як пояснити роботу своїми словами</summary><ul className="mt-3 list-disc space-y-2 pl-5">{artifact.studyTips.map((tip, index) => <li key={index}>{tip}</li>)}</ul></details>}</section>}
    <form onSubmit={event => { event.preventDefault(); void send(); }} className="min-w-0 space-y-4 rounded-2xl border border-line bg-surface p-4 md:p-6"><h2 className="text-xl font-extrabold">{!current ? "Яке завдання?" : help ? "Що робимо далі?" : "Продовжити або змінити роботу"}</h2>
      {current && help && <div role="group" aria-label="Що робимо далі" className="grid gap-2 sm:grid-cols-2">{CHOICES.map(item => <button key={item} type="button" aria-pressed={mode === item} disabled={busy} onClick={() => choose(item)} className={`min-h-12 rounded-2xl border-2 px-4 text-left font-bold disabled:opacity-50 ${mode === item ? "border-primary bg-primary/10" : "border-line bg-surface"}`}>{MODES[item].choice}</button>)}</div>}
      <label className="block font-bold">{current ? MODES[mode].label : "Умова завдання"}<textarea value={question} onChange={event => setQuestion(event.target.value)} maxLength={20000} rows={current ? 4 : 6} disabled={busy} placeholder={current ? MODES[mode].hint : "Встав текст завдання або напиши, що задано. Можна додати фото чи сторінку підручника."} className="mt-2 w-full rounded-xl border-2 border-line bg-surface-alt p-3 font-normal" /></label>{question.length > 15000 && <p className="text-[17px] text-muted">{question.length.toLocaleString("uk")} з 20 000 знаків</p>}
    {before.length > 0 && <section aria-label="Перед готовою роботою" className="space-y-3 rounded-2xl border-2 border-sun bg-sun/20 p-4"><h3 className="font-extrabold">Що зробити спершу</h3>
      <ol className="space-y-2">{before.map((step, index) => <li key={step.rule}>{step.href ? <Link href={step.href} className="flex min-h-12 items-center rounded-xl border border-line bg-surface px-4 font-bold">{index + 1}. {step.text}</Link>
        : <button type="button" disabled={busy || (step.rule === "attempt" && !steps.explained)} onClick={() => choose(step.rule === "explain" ? "explain" : "check")} className="flex min-h-12 w-full items-center rounded-xl border border-line bg-surface px-4 text-left font-bold disabled:opacity-60">{index + 1}. {step.text}</button>}</li>)}</ol></section>}
    {mode === "make" && <label className="block text-[17px] font-bold">У якому вигляді<select value={format} onChange={event => setFormat(event.target.value as HomeworkFormat)} disabled={busy} className="mt-2 min-h-12 w-full rounded-xl border border-line bg-surface-alt px-3"><option value="chat">Відповідь у чаті</option><option value="docx">Документ Word (.docx)</option><option value="pptx">Презентація PowerPoint (.pptx)</option></select></label>}
    {pages.length > 0 && <div><label className="block text-[17px] font-bold">Сторінка підручника, якщо треба<select aria-label="Додати сторінку підручника" value="" disabled={busy || selectedPages.length >= 2} onChange={event => { const page = Number(event.target.value); if (page && selectedPages.length < 2) setSelectedPages(previous => [...previous, page]); }} className="mt-2 min-h-12 w-full rounded-xl border border-line bg-surface-alt px-3"><option value="">Обери до двох сторінок</option>{pages.filter(page => !selectedPages.includes(page)).map(page => <option key={page} value={page}>Сторінка {page}</option>)}</select></label><div className="mt-2 flex flex-wrap gap-2">{selectedPages.map(page => <button key={page} type="button" disabled={busy} onClick={() => setSelectedPages(previous => previous.filter(value => value !== page))} className="min-h-12 rounded-full border border-secondary px-3 text-[17px]" aria-label={`Прибрати сторінку ${page}`}>Сторінка {page} ×</button>)}</div></div>}
    <div><input ref={fileInput} id="homework-files" type="file" multiple accept=".pdf,.txt,.png,.jpg,.jpeg,.webp" disabled={busy} onChange={event => setFiles([...(event.target.files ?? [])])} className="peer sr-only" /><label htmlFor="homework-files" className="inline-flex min-h-12 cursor-pointer items-center rounded-full border-2 border-line bg-surface px-5 font-bold peer-focus-visible:border-primary">📷 {files.length ? "Обрати інші файли" : "Додати фото або файл"}</label>
      {files.length > 0 && <p className="mt-2 break-words text-base">{files.map(file => file.name).join(", ")}</p>}<p className="mt-2 text-base text-muted">До трьох файлів, разом до 3 МБ. Для нового запиту додай файл ще раз.</p></div>
    {format === "pptx" && mode === "make" && <p className="text-base text-muted">Редаговані слайди з поясненнями для виступу, справжніми таблицями та авторськими схемами. Конкретні фото, репродукції чи карти потрібно додати окремо; ШІ позначить відсутнє.</p>}
    {error && <p role="alert" className="break-words text-[17px] text-danger">{error}</p>}<div className="flex flex-wrap gap-3"><button type="submit" disabled={busy || before.length > 0 || (!question.trim() && !files.length)} className="min-h-12 w-full rounded-full bg-primary px-6 font-extrabold text-white disabled:opacity-50 sm:w-auto">{pending ? "Надсилаємо…" : current?.work.state === "running" ? "Готуємо відповідь…" : !current && mode === "explain" ? "Поясни, як виконати" : MODES[mode].submit}</button>
      {!current && help && <button type="button" disabled={busy} onClick={() => setMode(mode === "make" ? "explain" : "make")} className="min-h-12 w-full rounded-full border-2 border-line bg-surface px-6 font-bold disabled:opacity-50 sm:w-auto">{mode === "make" ? "Краще спершу поясни" : "Потрібна готова робота"}</button>}</div>
    </form>
    {(works.length > 0 || current) && <section aria-label="Збережені роботи" className="rounded-2xl border border-line bg-surface p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-extrabold">Мої роботи до цього уроку</h2><button type="button" disabled={pending} onClick={() => navigateWork(null)} className="min-h-12 rounded-full border border-line px-4 font-bold disabled:opacity-50">＋ Нове завдання</button></div>{works.length > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{works.map(item => <button key={item.id} type="button" disabled={pending} aria-pressed={item.id === current?.id} onClick={() => navigateWork(item)} className={`min-h-12 min-w-0 rounded-xl border p-3 text-left text-[17px] ${item.id === current?.id ? "border-primary bg-surface-alt" : "border-line"}`}><span className="block break-words font-bold">{item.work.title}</span><span className="text-base text-muted">{item.work.state === "running" ? "Готується…" : item.work.state === "failed" ? "Потрібна увага" : item.work.result?.quality?.status === "draft" ? "Чернетка" : "Збережено"}</span></button>)}</div>}</section>}
  </main>;
}
