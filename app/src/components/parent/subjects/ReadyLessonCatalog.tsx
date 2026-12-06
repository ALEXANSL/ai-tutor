"use client";
import { ReviseLessonsDialog } from "./ReviseLessonsDialog";
import { LessonDeckButton, type LessonDeckState } from "./LessonDeckButton";
import Link from "next/link";
import { useState } from "react";
import { importedLessonHref } from "@/lib/imported-lesson-link";
import type { SubjectTopicOption } from "@/server/subjects/queries";

const menuItem = "flex min-h-11 w-full items-center rounded-lg px-3 text-left text-[15px] font-semibold hover:bg-p-bg";

/**
 * Lessons of one subject (audit 2026-12-03, finding 5): every row shows the
 * title, a status mark and ONE main button; everything else lives in «⋯».
 * Picking several lessons for a rework is a separate mode, so rows carry no
 * checkbox until the parent asks for it.
 */
export function ReadyLessonCatalog({ topics, canOpen, subjectId, extensions = [], decks = {} }: { decks?: Record<string, LessonDeckState>; extensions?: { mode?: string; projectId: string; title: string; baseTopicId: string | null; lessons: { topicId: string }[] }[]; topics: SubjectTopicOption[]; canOpen: boolean; subjectId?: string }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [revising, setRevising] = useState<string[] | null>(null);
  const [filter, setFilter] = useState("");
  const extensionTopics = new Set(extensions.filter(item => item.baseTopicId).flatMap(item => item.lessons.map(lesson => lesson.topicId)));
  const ready = topics.filter(topic => importedLessonHref(topic) && !extensionTopics.has(topic.id));
  const visible = ready.filter(topic => topic.title.toLocaleLowerCase("uk").includes(filter.trim().toLocaleLowerCase("uk")));
  const stopPicking = () => { setPicking(false); setSelected([]); };
  return <div className="space-y-3">
    <p className="text-[15px] text-p-muted">Готових уроків: {ready.length}. Дитина бачить їх у своєму розділі «Предмети».</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-1 basis-60 flex-col gap-1 text-sm font-bold">Знайти урок<input type="search" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Назва або номер параграфа" className="min-h-11 rounded-xl border border-p-line bg-p-bg px-3 text-[15px] font-normal" /></label>
      {subjectId && !picking && <button type="button" onClick={() => setPicking(true)} className="min-h-11 rounded-xl border border-p-line px-3 text-sm font-bold">Переробити кілька уроків</button>}
    </div>
    {subjectId && picking && <div className="sticky top-16 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-p-primary bg-p-surface p-3 text-sm shadow-sm min-[820px]:top-2">
      <span className="font-bold">Познач до 6 уроків: вибрано {selected.length}</span>
      <button type="button" disabled={!selected.length} onClick={() => setRevising(selected)} className="min-h-11 rounded-xl bg-p-primary px-4 font-bold text-white disabled:opacity-50">Далі</button>
      <button type="button" onClick={stopPicking} className="min-h-11 px-2 underline">Скасувати</button>
    </div>}
    {subjectId && revising && <ReviseLessonsDialog subjectId={subjectId} topics={ready.filter(topic => revising.includes(topic.id))} onClose={() => { setRevising(null); stopPicking(); }} />}
    <ul className="divide-y divide-p-line rounded-xl border border-p-line">{visible.map(topic => {
      const deck = decks[topic.id];
      const versions = extensions.filter(item => item.baseTopicId === topic.id);
      const checked = selected.includes(topic.id);
      return <li key={topic.id} className={`flex items-center gap-3 p-3 ${checked ? "bg-[color-mix(in_srgb,var(--p-primary)_8%,transparent)]" : ""}`}>
        {subjectId && picking && <input type="checkbox" className="h-6 w-6 flex-none" aria-label={`Вибрати урок: ${topic.title}`} checked={checked} disabled={!checked && selected.length >= 6} onChange={event => setSelected(previous => event.target.checked ? [...previous, topic.id] : previous.filter(id => id !== topic.id))} />}
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-bold leading-snug">{topic.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-p-muted">
            {topic.pageFrom !== null && <span>с. {topic.pageFrom}{topic.pageTo !== null && topic.pageTo !== topic.pageFrom ? `–${topic.pageTo}` : ""}</span>}
            {deck && <span className="rounded-full border border-p-success px-2 font-bold text-p-success">Презентація: {deck.label}</span>}
            {topic.hasVideoLesson && <span className="rounded-full border border-p-line px-2">Є відео</span>}
            {versions.map(item => <Link key={item.projectId} href={`/parent/studio/${item.projectId}`} className="font-bold text-p-primary underline">{item.mode === "revision" ? "Нова версія" : "Розширення"}: {item.title}</Link>)}
          </div>
        </div>
        {!picking && <div className="flex flex-none items-center gap-1">
          {/* One main action per row. */}
          {canOpen
            ? <Link href={importedLessonHref(topic)!} className="inline-flex min-h-11 items-center rounded-xl bg-p-primary px-4 text-sm font-bold text-white">Відкрити</Link>
            : subjectId && deck && <Link href={`/parent/studio/presentations/${deck.id}`} className="inline-flex min-h-11 items-center rounded-xl bg-p-primary px-4 text-sm font-bold text-white">▶ Дивитися</Link>}
          {subjectId && <details className="relative">
            <summary aria-label={`Інші дії: ${topic.title}`} className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-xl text-xl font-bold text-p-muted hover:bg-p-bg [&::-webkit-details-marker]:hidden">⋯</summary>
            <div className="absolute right-0 z-20 mt-1 flex w-72 flex-col gap-1 rounded-xl border border-p-line bg-p-surface p-2 text-p-text shadow-lg">
              <LessonDeckButton subjectId={subjectId} topicId={topic.id} title={topic.title} deck={deck} variant="menu" />
              <Link href={`/parent/studio/new?subject=${subjectId}&topic=${topic.id}`} className={menuItem}>Розширити з ШІ</Link>
              <button type="button" onClick={() => setRevising([topic.id])} className={menuItem}>Переробити урок</button>
              <Link href={`/parent/audio-lessons/new?subject=${subjectId}&topic=${encodeURIComponent(topic.id)}`} className={menuItem}>Підготувати аудіоурок</Link>
              <Link href={`/parent/subjects/${subjectId}/video-script?topic=${encodeURIComponent(topic.id)}`} className={menuItem}>Сценарій для відео (Pictory)</Link>
            </div>
          </details>}
        </div>}
      </li>;
    })}</ul>
    {!visible.length && <p role="status" className="text-sm text-p-muted">За цим запитом уроків не знайдено.</p>}
  </div>;
}
