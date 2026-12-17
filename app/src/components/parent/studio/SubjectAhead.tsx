"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { linkTopicWorkAction, queueSubjectAheadAction, type SubjectAheadResult } from "@/app/actions/subject-ahead";
import { isCheckTopic, SUBJECT_AHEAD_MAX } from "@/lib/subject-ahead";
import { parentButton, parentInput } from "@/app/parent/ui";
import { withReturnTo } from "@/lib/return-to";

/** One textbook topic of the plan, serialised by the page. */
export interface AheadTopicView {
  id: string; number: number; title: string; href: string | null;
  work: { id?: string; href: string; label: string; done: boolean; stuck: boolean } | null;
  /** The last school date of this topic from the diary. */
  school: string | null;
}
export interface AheadView {
  subject: { id: string; name: string }; book: string | null; topics: AheadTopicView[];
  /** Index of the first topic after the last prepared or last school topic. */
  next: number; lastPrepared: string | null; lastSchool: { title: string; date: string } | null;
  /** D-212: ready lessons and presentations of the subject, to tie one to a topic by hand. */
  works?: { id: string; title: string }[];
}

const chip = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";
const shortDate = (date: string) => new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const lessons = (count: number) => count === 1 ? "урок" : count >= 2 && count <= 4 ? "уроки" : "уроків";
const FROM = (subjectId: string) => `/parent/studio?tab=ahead&subject=${subjectId}`;

/** D-194 (Alex 2026-12-15): prepare the next textbook topics of one subject ahead of school.
 * The page shows what is already prepared and where school is, offers the following topics,
 * and nothing is ticked or spent before «Підготувати». */
export function SubjectAhead({ view, defaultBudget = 3, budget: month = null }: { view: AheadView; defaultBudget?: number; budget?: { left: number; estimateUsd: number } | null }) {
  const open = (topic: AheadTopicView) => !topic.work || topic.work.stuck;
  const upcoming = useMemo(() => view.topics.slice(view.next), [view]);
  // Quick buttons take new topics only; test and self-check pages are ticked by hand.
  const upcomingOpen = useMemo(() => upcoming.filter(topic => open(topic) && !isCheckTopic(topic.title)), [upcoming]);
  const missed = useMemo(() => view.topics.slice(0, view.next).filter(open), [view]);
  const done = useMemo(() => view.topics.filter(topic => topic.work && !topic.work.stuck), [view]);
  const [picked, setPicked] = useState<string[]>([]);
  const [shown, setShown] = useState(15);
  const [wish, setWish] = useState("");
  const [queueId, setQueueId] = useState<string | null>(null);
  const [results, setResults] = useState<SubjectAheadResult[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const from = FROM(view.subject.id);

  const set = (ids: string[]) => { setQueueId(null); setNote(ids.length > SUBJECT_AHEAD_MAX ? `За один раз — до ${SUBJECT_AHEAD_MAX} тем.` : ""); setPicked(ids.slice(0, SUBJECT_AHEAD_MAX)); };
  const toggle = (id: string, on: boolean) => set(on ? [...picked, id] : picked.filter(item => item !== id));
  const pickNext = (count: number) => { const ids = upcomingOpen.slice(0, count).map(topic => topic.id); setShown(current => Math.max(current, count + 5)); set(ids); };
  const chosen = view.topics.filter(topic => picked.includes(topic.id));
  const cost = month ? month.estimateUsd * chosen.length : 0;

  const launch = () => start(async () => {
    setError("");
    const id = queueId ?? crypto.randomUUID(); setQueueId(id);
    const response = await queueSubjectAheadAction({ queueId: id, subjectId: view.subject.id, topicIds: chosen.map(topic => topic.id), wish, budgetUsd: defaultBudget });
    if (response.status === "error") { setError(response.message); return; }
    setResults(response.results);
    const ok = new Set(response.results.filter(result => result.status === "ok").map(result => result.topicId));
    setPicked(current => current.filter(item => !ok.has(item)));
    if (response.results.every(result => result.status === "ok")) setQueueId(null);
  });

  const row = (topic: AheadTopicView) => {
    const on = picked.includes(topic.id);
    return <li key={topic.id} className={`flex min-w-0 flex-wrap items-start gap-1 ${on ? "bg-[color-mix(in_srgb,var(--p-primary)_8%,transparent)]" : ""}`}>
      <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-start gap-3 px-3 py-2.5">
        <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0" checked={on} onChange={event => toggle(topic.id, event.target.checked)} aria-label={`Підготувати: ${topic.title}`} />
        <span className="w-7 shrink-0 pt-0.5 text-right text-sm font-bold text-p-muted">{topic.number}.</span>
        <span className="min-w-0 flex-1">
          <span className="block break-words font-bold leading-snug">{topic.title}</span>
          {(topic.school || topic.work?.stuck || !topic.href || isCheckTopic(topic.title)) && <span className="mt-0.5 block text-xs text-p-muted">{[topic.school ? `у школі ${shortDate(topic.school)}` : "", topic.work?.stuck ? "попередня спроба зупинилась" : "", isCheckTopic(topic.title) ? "перевірна робота" : "", !topic.href ? "уроку в базі ще немає — зробимо з підручника" : ""].filter(Boolean).join(" · ")}</span>}
        </span>
      </label>
      {topic.work && <Link href={withReturnTo(topic.work.href, from)} className="mx-3 mb-2 ml-[4.75rem] inline-flex min-h-11 items-center text-sm font-bold text-p-primary">{topic.work.label} ›</Link>}
      {topic.work?.done && topic.work.id && <UnlinkButton subjectId={view.subject.id} topicId={topic.id} workId={topic.work.id} />}
    </li>;
  };

  if (!view.topics.length) return <p className="rounded-2xl border border-dashed border-p-line p-5 text-sm text-p-muted">У предмета «{view.subject.name}» ще немає уроків підручника в нашій базі, тож плану тем немає. Урок на окрему тему можна зробити кнопкою «✨ Створити новий урок».</p>;
  return <div className="space-y-5">
    <section aria-label="Де ми зараз" className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-p-line bg-p-surface p-4"><p className="text-sm text-p-muted">Підготовлено тем</p><p className="text-2xl font-bold">{done.length} з {view.topics.length}</p></div>
      <div className="rounded-2xl border border-p-line bg-p-surface p-4"><p className="text-sm text-p-muted">Остання підготовлена тема</p><p className="break-words font-bold">{view.lastPrepared ?? "Ще немає"}</p></div>
      <div className="rounded-2xl border border-p-line bg-p-surface p-4"><p className="text-sm text-p-muted">У школі зараз</p><p className="break-words font-bold">{view.lastSchool ? `${view.lastSchool.title} · ${shortDate(view.lastSchool.date)}` : "Щоденник ще не показав тем"}</p></div>
    </section>
    {view.book && <p className="text-sm text-p-muted">План тем — у порядку підручника ({view.book}): спершу уроки нашої бази, далі теми самого підручника.</p>}

    <section aria-label="Наступні теми" className="overflow-hidden rounded-2xl border border-p-line bg-p-surface">
      <div className="space-y-2 border-b border-p-line bg-p-bg p-3">
        <h2 className="text-lg font-bold">Наступні теми{upcoming[0] ? ` після «${view.topics[view.next - 1]?.title ?? "початку"}»` : ""}</h2>
        {upcomingOpen.length > 0 ? <div className="flex flex-wrap gap-2">
          {[5, 10].filter(count => count === 5 || upcomingOpen.length > 5).map(count => <button key={count} type="button" className={chip} onClick={() => pickNext(count)}>Вибрати наступні {Math.min(count, upcomingOpen.length)}</button>)}
          {picked.length > 0 && <button type="button" className={chip} onClick={() => set([])}>Зняти всі галочки</button>}
          {note && <span role="status" className="self-center text-sm font-bold">{note}</span>}
        </div> : <p className="text-sm text-p-muted">Усі наступні теми вже підготовлені або готуються.</p>}
      </div>
      {upcoming.length > 0 && <ol className="divide-y divide-p-line">{upcoming.slice(0, shown).map(row)}</ol>}
      {upcoming.length > shown && <button type="button" className="min-h-11 w-full border-t border-p-line text-sm font-bold text-p-primary" onClick={() => setShown(current => current + 15)}>Показати ще ({upcoming.length - shown})</button>}
    </section>

    {missed.length > 0 && <details className="rounded-2xl border border-p-line bg-p-surface">
      <summary className="min-h-11 cursor-pointer p-3 font-bold">Раніші теми без уроку ({missed.length})</summary>
      <ol className="divide-y divide-p-line border-t border-p-line">{missed.map(row)}</ol>
    </details>}
    {done.length > 0 && <details className="rounded-2xl border border-p-line bg-p-surface">
      <summary className="min-h-11 cursor-pointer p-3 font-bold">Уже підготовлено ({done.length})</summary>
      <ol className="divide-y divide-p-line border-t border-p-line">{done.map(topic => <li key={topic.id} className="flex flex-wrap items-center gap-2 px-3 py-2"><span className="w-7 text-right text-sm font-bold text-p-muted">{topic.number}.</span><span className="min-w-0 flex-1 break-words">{topic.title}</span>{topic.work && <Link href={withReturnTo(topic.work.href, from)} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">{topic.work.done ? "✓ " : "⏳ "}{topic.work.label} ›</Link>}{topic.work?.done && topic.work.id && <UnlinkButton subjectId={view.subject.id} topicId={topic.id} workId={topic.work.id} />}</li>)}</ol>
    </details>}
    {(view.works?.length ?? 0) > 0 && <LinkLessonPanel subjectId={view.subject.id} topics={view.topics.filter(open)} works={view.works!} />}

    {(chosen.length > 0 || results.length > 0) && <section aria-label="Підготовка" className="sticky bottom-3 z-10 space-y-3 rounded-2xl border border-p-line bg-p-surface p-4 shadow-lg">
      {results.length > 0 && <div role="status" className="space-y-1 text-sm">
        <p className="font-bold">Запущено: {results.filter(result => result.status === "ok").length} з {results.length}. Можна закрити сторінку: уроки готуються самі.</p>
        <ul className="space-y-1">{results.map(result => <li key={result.topicId} className="break-words">{result.status === "ok" ? <Link href={withReturnTo(`/parent/studio/${result.projectId}`, from)} className="font-bold text-p-primary">{result.label} →</Link> : <span>{result.label}: {result.message}</span>}</li>)}</ul>
        <button type="button" className="min-h-11 text-sm font-bold text-p-muted" onClick={() => setResults([])}>Сховати</button>
      </div>}
      {chosen.length > 0 && <>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={pending} className={parentButton} onClick={launch}>{pending ? "Запускаю…" : `Підготувати (${chosen.length})`}</button>
          {month && <span className={`text-sm ${cost > month.left ? "font-bold text-p-danger" : ""}`}>≈ ${cost.toFixed(0)} за {chosen.length} {lessons(chosen.length)} · залишок ліміту ≈ ${month.left.toFixed(0)}</span>}
        </div>
        {month && cost > month.left && <p className="text-sm font-bold text-p-danger">Підготуються перші теми, що вміщуються в місячний ліміт.</p>}
        {error && <p role="alert" className="text-sm font-bold">{error}</p>}
        <details className="text-sm"><summary className="min-h-11 cursor-pointer py-2 font-bold">Що підготуємо ({chosen.length}), побажання</summary>
          <div className="mt-2 space-y-3">
            <ol className="max-h-40 space-y-1 overflow-y-auto">{chosen.map(topic => <li key={topic.id} className="break-words">{topic.number}. {topic.title}</li>)}</ol>
            <p className="text-p-muted">Кожна тема — окремий розширений урок на основі нашого уроку підручника з озвученою презентацією, по черзі, у фоні.</p>
            <label className="block font-bold">Побажання до всіх цих уроків (необов’язково)
              <textarea value={wish} maxLength={2000} rows={2} placeholder="Напр.: більше задач з життя, наприкінці коротка самоперевірка" onChange={event => { setQueueId(null); setWish(event.target.value); }} className={`${parentInput} mt-1`} />
            </label>
          </div>
        </details>
      </>}
    </section>}
  </div>;
}

/** D-212: «не той урок» — the lesson stops counting for this topic, which is offered again. */
function UnlinkButton({ subjectId, topicId, workId }: { subjectId: string; topicId: string; workId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return <span className="inline-flex items-center gap-2">
    <button type="button" disabled={pending} className="inline-flex min-h-11 items-center px-2 text-sm text-p-muted underline"
      onClick={() => start(async () => { const result = await linkTopicWorkAction({ subjectId, topicId, workId, on: false }); setError(result.status === "error" ? result.message : ""); })}>
      {pending ? "Відв’язую…" : "Не той урок — відв’язати"}
    </button>
    {error && <span role="alert" className="text-sm font-bold">{error}</span>}
  </span>;
}

/** D-212 (Alex 2026-12-17): a ready lesson the plan did not recognise is tied to its topic in two clicks. */
function LinkLessonPanel({ subjectId, topics, works }: { subjectId: string; topics: AheadTopicView[]; works: { id: string; title: string }[] }) {
  const [topicId, setTopicId] = useState("");
  const [workId, setWorkId] = useState("");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  if (!topics.length) return null;
  const link = () => start(async () => {
    const result = await linkTopicWorkAction({ subjectId, topicId, workId, on: true });
    if (result.status === "error") { setMessage(result.message); return; }
    setMessage("Готово: тема тепер має урок."); setTopicId(""); setWorkId("");
  });
  return <details className="rounded-2xl border border-p-line bg-p-surface">
    <summary className="min-h-11 cursor-pointer p-3 font-bold">Урок уже є, а тема тут без уроку? Прив’язати</summary>
    <div className="space-y-3 border-t border-p-line p-3">
      <p className="text-sm text-p-muted">Вибери тему і готовий урок чи презентацію про неї. Тема перестане пропонуватись до підготовки, тож дубля не буде.</p>
      <label className="block text-sm font-bold">Тема
        <select value={topicId} onChange={event => { setTopicId(event.target.value); setMessage(""); }} className={`${parentInput} mt-1`}>
          <option value="">— вибери тему —</option>
          {topics.map(topic => <option key={topic.id} value={topic.id}>{topic.number}. {topic.title}</option>)}
        </select>
      </label>
      <label className="block text-sm font-bold">Готовий урок
        <select value={workId} onChange={event => { setWorkId(event.target.value); setMessage(""); }} className={`${parentInput} mt-1`}>
          <option value="">— вибери урок —</option>
          {works.map(work => <option key={work.id} value={work.id}>{work.title}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={parentButton} disabled={pending || !topicId || !workId} onClick={link}>{pending ? "Зберігаю…" : "Прив’язати"}</button>
        {message && <span role="status" className="text-sm font-bold">{message}</span>}
      </div>
    </div>
  </details>;
}
