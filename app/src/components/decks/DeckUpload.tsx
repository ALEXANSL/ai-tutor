"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { deckLessonsAction, generateLessonDeck, mathDeckOptionsAction, startDeck } from "@/app/actions/narrated-decks";
import { MATH_DECK_FORMATS, MATH_FORMAT_LABELS, MATH_PROBLEMS_RECOMMENDED, type MathDeckFormat } from "@/lib/math-deck";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import { openSourceUpload, putSourceUpload, sourceUploadErrorMessage } from "@/lib/upload-source";
import { withBusySignal } from "@/lib/busy-signal";
import { parentButton, parentInput } from "@/app/parent/ui";

export function DeckUpload({ subjects, generate = false }: { generate?: boolean; subjects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [subject, setSubject] = useState(""), [file, setFile] = useState<File>(), [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0), [message, setMessage] = useState("");
  const [topic, setTopic] = useState(""), [topics, setTopics] = useState<{ id: string; title: string }[]>([]);
  const [loading, setLoading] = useState(false), [topicError, setTopicError] = useState(false);
  const [wishes, setWishes] = useState("");
  // D-159: maths modules — theory, textbook problems, a summary of adjacent topics.
  const [math, setMath] = useState<{ problems: string[] } | null>(null);
  const [format, setFormat] = useState<MathDeckFormat>("theory");
  const [problems, setProblems] = useState(""), [summary, setSummary] = useState<string[]>([]);
  /** Any change of the request makes a new deck (a repeated press of the same request does not). */
  function changed() { ticket.current = ""; }
  async function chooseTopic(value: string) {
    changed(); setTopic(value); setMath(null); setFormat("theory"); setProblems(""); setSummary([]);
    if (!generate || !value) return;
    try { const options = await mathDeckOptionsAction(subject, value); if (options.math) setMath({ problems: options.problems }); } catch { /* an ordinary lesson form */ }
  }
  const ticket = useRef("");
  const sequence = useRef(0);
  async function chooseSubject(value: string) {
    const request = ++sequence.current;
    ticket.current = "";
    setSubject(value); setTopic(""); setTopics([]); setTopicError(false); setLoading(!!value);
    if (!value) return;
    try {
      const options = await deckLessonsAction(value);
      if (request === sequence.current) setTopics(options);
    } catch { if (request === sequence.current) setTopicError(true); }
    finally { if (request === sequence.current) setLoading(false); }
  }
  const upload = useRef<{ session?: string; driveId?: string }>({});
  const lock = useRef(false);
  async function start() {
    if (lock.current || !subject) return;
    if (generate) {
      if (!topic) return;
      lock.current = true; setBusy(true); setMessage("");
      try {
        ticket.current ||= crypto.randomUUID();
        const id = await generateLessonDeck(subject, topic, wishes, ticket.current, math ? { format, problems, summaryTopicIds: summary } : undefined);
        router.push(`/parent/studio/presentations/${id}`);
      } catch (error) { setMessage(error instanceof Error ? error.message : "Не вдалося почати підготовку."); }
      finally { lock.current = false; setBusy(false); }
      return;
    }
    if (!file) return;
    if (!/\.pptx$/i.test(file.name) || !file.size || file.size > MAX_UPLOAD_BYTES) { setMessage("Обери непорожній файл PPTX до 50 МБ."); return; }
    lock.current = true; setBusy(true); setMessage("");
    try {
      const id = await withBusySignal(async () => {
        const saved = upload.current;
        const resume = !!saved.session;
        saved.session ??= await openSourceUpload(file);
        saved.driveId ??= await putSourceUpload(file, saved.session, setProgress, resume);
        return startDeck(saved.driveId, subject, topic || null);
      });
      router.push(`/parent/studio/presentations/${id}`);
    } catch (error) { setMessage(sourceUploadErrorMessage(error)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div className="space-y-4">
    <label className="block font-bold">Предмет<select className={parentInput} value={subject} disabled={busy} onChange={e => void chooseSubject(e.target.value)}><option value="">Оберіть предмет</option>{subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {subject && <label className="block font-bold">{generate ? "Готовий урок" : "Урок (необов’язково)"}<select className={parentInput} value={topic} disabled={busy || loading} onChange={e => void chooseTopic(e.target.value)}><option value="">{loading ? "Завантажуємо уроки…" : generate ? "Вибери урок" : "Додатковий матеріал предмета"}</option>{topics.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label>}
    {subject && (!generate || topic) && <p className="text-sm text-p-muted">{topic ? "Після публікації презентація відкриватиметься з вибраного уроку." : "Після публікації презентація з’явиться в розділі «Додаткові матеріали предмета»."}</p>}
    {topicError && <p role="status">Не вдалося завантажити список уроків. <button type="button" disabled={busy} className="underline" onClick={() => void chooseSubject(subject)}>Оновити список</button></p>}
    {generate && math && <fieldset className="space-y-2" disabled={busy}>
      <legend className="font-bold">Що зробити з цього уроку математики</legend>
      {MATH_DECK_FORMATS.filter(f => f !== "problems" || math.problems.length).map(f => <label key={f} className="flex items-center gap-2"><input type="radio" name="math-format" checked={format === f} onChange={() => { changed(); setFormat(f); }} />{MATH_FORMAT_LABELS[f]}</label>)}
      {format === "problems" && <label className="block font-bold">Номери задач<input className={parentInput} value={problems} placeholder="наприклад 131–136" onChange={e => { changed(); setProblems(e.target.value); }} />
        <span className="block text-sm font-normal text-p-muted">Задачі уроку: {math.problems.join(", ")}. Найкраще {MATH_PROBLEMS_RECOMMENDED.min}–{MATH_PROBLEMS_RECOMMENDED.max} задач на одну презентацію (10–15 хвилин).</span></label>}
      {format === "summary" && <div><p className="font-bold">Які ще теми охопити (2–4 суміжні)</p>{topics.filter(t => t.id !== topic).map(t => <label key={t.id} className="flex items-center gap-2"><input type="checkbox" checked={summary.includes(t.id)} onChange={e => { changed(); setSummary(e.target.checked ? [...summary, t.id] : summary.filter(id => id !== t.id)); }} />{t.title}</label>)}</div>}
    </fieldset>}
    {generate ? <label className="block font-bold">Побажання (необов’язково)<textarea className={parentInput} value={wishes} maxLength={2000} disabled={busy} onChange={e => { changed(); setWishes(e.target.value); }} /></label> : <label className="block font-bold">Авторська презентація<input type="file" accept=".pptx" className={parentInput} disabled={busy} onChange={e => { setFile(e.target.files?.[0]); upload.current = {}; setMessage(""); setProgress(0); }} /></label>}
    <button className={parentButton} disabled={!subject || (generate ? !topic || (format === "problems" && !problems.trim()) || (format === "summary" && !summary.length) : !file) || busy} onClick={start}>{generate ? (busy ? "Починаємо підготовку…" : "Створити презентацію до уроку") : busy ? `Завантаження · ${progress}%` : "Підготувати озвучення слайдів"}</button>
    {message && <p role="alert">{message}</p>}
  </div>;
}
