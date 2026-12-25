"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { MathText } from "@/components/shared/MathText";
import { HANDBOOK, HANDBOOK_SECTIONS, searchHandbook, type HandbookCard, type HandbookStatus } from "@/lib/math-handbook";
import { HandbookPicture } from "./HandbookPicture";

export interface HandbookLesson { href: string; title: string; kind: "deck" | "text" }
const STATUS: Record<HandbookStatus, { icon: string; label: string; tone: string }> = {
  now: { icon: "📍", label: "Зараз", tone: "bg-sun text-[#2b2a28]" },
  past: { icon: "✓", label: "Вже вчили", tone: "bg-secondary/20" },
  ahead: { icon: "→", label: "Попереду", tone: "bg-surface-alt" },
};
const FILTERS = [["all", "Усе"], ["now", "Зараз"], ["past", "Вже вчили"], ["ahead", "Попереду"]] as const;
const PATH = "/handbook/math";

function Badge({ status }: { status: HandbookStatus }) {
  const { icon, label, tone } = STATUS[status];
  return <span className={`inline-flex flex-none items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${tone}`}><span aria-hidden="true">{icon}</span>{label}</span>;
}

/** D-258: the handbook. The open card lives in the address, so the tablet's «Назад» returns to the list. */
export function MathHandbook({ statuses, lessons, back }: { statuses: Record<string, HandbookStatus> | null; lessons: Record<string, HandbookLesson[]>; back: { href: string; label: string } }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const openId = useSearchParams().get("card");
  const card = HANDBOOK.find(item => item.id === openId) ?? null;
  const scroll = useRef(0);
  const shown = card?.id ?? null;
  useEffect(() => { window.scrollTo(0, shown ? 0 : scroll.current); }, [shown]);

  const found = useMemo(() => searchHandbook(HANDBOOK, query).filter(item => filter === "all" || statuses?.[item.id] === filter), [query, filter, statuses]);
  const open = (id: string | null, replace = false) => {
    if (!card) scroll.current = window.scrollY;
    window.history[replace ? "replaceState" : "pushState"](null, "", id ? `${PATH}?card=${id}` : PATH);
  };

  if (card) return <OpenCard card={card} status={statuses?.[card.id]} lessons={lessons[card.id] ?? []} onClose={() => open(null)} onGo={id => open(id, true)} />;

  const now = statuses ? HANDBOOK.filter(item => statuses[item.id] === "now") : [];
  return (
    <main className="mx-auto max-w-6xl px-4 pt-5 pb-28 sm:px-6">
      <Link href={back.href} className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-muted underline">{back.label}</Link>
      <h1 className="text-2xl">Довідник з математики</h1>
      <p className="mt-1 text-sm text-muted">Коротко: правило, приклад і де легко помилитися.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Пошук у довіднику" placeholder="Що шукаєш? Наприклад, знижка" className="min-h-13 w-full max-w-md rounded-2xl border-2 border-line bg-surface px-4 text-base" />
        {statuses && FILTERS.map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`min-h-12 rounded-2xl border-2 px-4 text-sm font-bold ${filter === id ? "border-primary bg-primary/15" : "border-line bg-surface"}`}>{label}</button>)}
      </div>
      {now.length > 0 && filter === "all" && !query.trim() && (
        <section aria-label="Зараз у школі" className="mt-6 rounded-3xl border-2 border-sun p-4"><h2 className="mb-3 text-lg">📍 Зараз у школі</h2><Cards cards={now} onOpen={open} /></section>
      )}
      {HANDBOOK_SECTIONS.map(section => {
        const cards = found.filter(item => item.section === section.id);
        return cards.length > 0 && <section key={section.id} aria-label={section.title} className="mt-7"><h2 className="mb-3 text-lg"><span aria-hidden="true">{section.icon}</span> {section.title}</h2><Cards cards={cards} statuses={statuses} onOpen={open} /></section>;
      })}
      {!found.length && <p className="mt-6 rounded-2xl bg-surface-alt px-4 py-4 text-sm">Нічого не знайшлося. Спробуй коротше слово, наприклад «дріб» або «коло».</p>}
    </main>
  );
}

function Cards({ cards, statuses, onOpen }: { cards: readonly HandbookCard[]; statuses?: Record<string, HandbookStatus> | null; onOpen: (id: string) => void }) {
  return (
    <ul className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]">
      {cards.map(card => {
        const status = statuses?.[card.id];
        return (
          <li key={card.id} className="min-w-0">
            <button type="button" onClick={() => onOpen(card.id)} className="flex h-full min-h-16 w-full flex-col items-start justify-center gap-2 rounded-2xl border border-line bg-surface p-4 text-left transition-transform active:scale-[.98]">
              <b className="text-base leading-snug">{card.title}</b>
              {status && card.grade === 6 && <Badge status={status} />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function OpenCard({ card, status, lessons, onClose, onGo }: { card: HandbookCard; status?: HandbookStatus; lessons: HandbookLesson[]; onClose: () => void; onGo: (id: string) => void }) {
  const index = HANDBOOK.indexOf(card);
  const [previous, next] = [HANDBOOK[index - 1], HANDBOOK[index + 1]];
  const step = "min-h-14 rounded-2xl border-2 border-line bg-surface px-4 py-2 text-sm font-bold";
  return (
    <main className="mx-auto max-w-4xl px-4 pt-5 pb-28 sm:px-6">
      <button type="button" onClick={onClose} className="mb-3 min-h-12 pr-16 text-sm font-bold text-muted underline">← До всіх карток</button>
      <article className="rounded-3xl border border-line border-t-8 border-t-sky bg-surface p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3"><h1 className="text-2xl">{card.title}</h1>{status && card.grade === 6 && <Badge status={status} />}</div>
        <div className={`mt-4 grid gap-6 ${card.picture ? "min-[760px]:grid-cols-[1.2fr_1fr]" : ""}`}>
          <div>
            <ul className="space-y-2.5">{card.rule.map(line => <li key={line} className="flex gap-3 text-base"><span className="mt-2.5 h-2.5 w-2.5 flex-none rounded-full bg-sky" aria-hidden="true" /><MathText text={line} /></li>)}</ul>
            {card.formula && <p className="mt-4 overflow-x-auto rounded-2xl bg-sky/15 px-4 py-4 text-center text-xl"><MathText text={card.formula} /></p>}
          </div>
          {card.picture && <HandbookPicture kind={card.picture} className="mx-auto w-full max-w-sm self-center" />}
        </div>
        <section className="mt-5 rounded-2xl bg-surface-alt px-4 py-4"><h2 className="mb-2 text-base">Приклад</h2>{card.example.map(line => <p key={line} className="overflow-x-auto py-1 text-base"><MathText text={line} /></p>)}</section>
        {card.careful && <p className="mt-4 rounded-2xl border-l-8 border-sun bg-sun/15 px-4 py-3 text-base"><b>Зверни увагу. </b><MathText text={card.careful} /></p>}
        {card.trainer && <Link href="/trainer/multiplication" className="mt-5 inline-flex min-h-14 items-center rounded-2xl bg-primary px-6 text-base font-extrabold text-[#2b1408]">⭐ Тренувати таблицю</Link>}
        {lessons.length > 0 && <section className="mt-5"><h2 className="mb-2 text-base">Повний урок</h2><div className="flex flex-col items-start gap-2">{lessons.map(lesson => <Link key={lesson.href} href={lesson.href} className="inline-flex min-h-12 max-w-full items-center gap-2 rounded-2xl border-2 border-line px-4 py-2 text-sm font-bold"><span aria-hidden="true">{lesson.kind === "deck" ? "▶" : "📖"}</span>{lesson.title}</Link>)}</div></section>}
      </article>
      <nav aria-label="Сусідні картки" className="mt-4 grid grid-cols-2 gap-3">
        {previous ? <button type="button" onClick={() => onGo(previous.id)} className={`${step} text-left`}>← {previous.title}</button> : <span />}
        {next && <button type="button" onClick={() => onGo(next.id)} className={`${step} text-right`}>{next.title} →</button>}
      </nav>
    </main>
  );
}
