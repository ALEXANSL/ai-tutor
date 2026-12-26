"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveTrainerAction } from "@/app/actions/trainer";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { almostCount, applyAnswers, buildRound, emptyProgress, FACTS, factKey, glue, learnedCount, mapName, starLevel, trick, type Fact, type Question, type TrainerAnswer, type TrainerProgress } from "@/lib/times-trainer";
import { FactPicture } from "./FactPicture";
import { TrainerRound } from "./TrainerRound";
import { useTrainerSync } from "./useTrainerSync";

const NUMBERS = [2, 3, 4, 5, 6, 7, 8, 9];
const STAR = { off: "✦", dim: "☆", glow: "☆", bright: "★", gold: "★" } as const;
const CELL = {
  off: "bg-white/5 text-white/60",
  dim: "bg-white/15 text-white",
  glow: "bg-white/15 text-[#ffd873] ring-1 ring-inset ring-[#ffc53d]/70",
  bright: "bg-[#ffc53d]/30 text-[#ffe3a0]",
  gold: "bg-[#ffc53d] text-[#1b1830]",
} as const;
const LEVEL_NAME = { off: "ще не траплялось", dim: "вчимо", glow: "майже знаю", bright: "знаю", gold: "пам’ятаю миттєво" } as const;
export const MAIN = "inline-flex min-h-14 items-center justify-center rounded-2xl bg-primary px-6 text-base font-extrabold text-[#2b1408] shadow-sm transition-transform active:scale-[.98]";

type View = { name: "map" } | { name: "round"; id: number; questions: Question[]; before: TrainerProgress } | { name: "result"; before: TrainerProgress; missed: Fact[]; right: number; total: number };

/** D-258: «Зоряна карта» — the map (and learning table), the round and its result. */
export function TimesTrainer({ childId, today, initial, back }: { childId: string; today: string; initial: TrainerProgress | null; back: { href: string; label: string } }) {
  const [progress, setProgress] = useState<TrainerProgress>(initial ?? emptyProgress());
  const [view, setView] = useState<View>({ name: "map" });
  const [table, setTable] = useState<number | null>(null);
  const [open, setOpen] = useState<{ a: number; b: number } | null>(null);
  const { send, waiting } = useTrainerSync<TrainerProgress, TrainerAnswer>(`trainer-times:${childId}`, saveTrainerAction, setProgress);

  useEffect(() => { if (view.name !== "map") window.scrollTo(0, 0); }, [view]);
  const start = () => setView({ name: "round", id: Date.now(), questions: buildRound(progress, today, table), before: progress });
  const record = useCallback((answers: TrainerAnswer[], finished: boolean) => {
    setProgress(current => applyAnswers(current, answers, today, finished));
    send(answers, finished);
  }, [send, today]);

  if (view.name === "round") {
    return <TrainerRound key={view.id} questions={view.questions} onAnswers={record} onExit={() => setView({ name: "map" })}
      onFinish={(missed, right, total) => setView({ name: "result", before: view.before, missed: missed.map(q => q.fact), right, total })} />;
  }

  const learned = learnedCount(progress);
  const almost = almostCount(progress);
  const map = mapName(learned);
  if (view.name === "result") {
    const grown = FACTS.filter(fact => ["bright", "gold"].includes(starLevel(progress.facts[fact.key])) && !["bright", "gold"].includes(starLevel(view.before.facts[fact.key])));
    const closer = FACTS.filter(fact => starLevel(progress.facts[fact.key]) === "glow" && ["off", "dim"].includes(starLevel(view.before.facts[fact.key])));
    return (
      <main className="mx-auto max-w-2xl px-5 pt-6 pb-28 text-center">
        <Vohnyk mood="joy" className="trainer-pop mx-auto h-28 w-28" />
        <h1 className="mt-3 text-2xl">Раунд завершено!</h1>
        <p className="mt-2 text-base">Одразу правильно: <b>{view.right} з {view.total}</b></p>
        <div className="mt-5 grid gap-3 text-left">
          {grown.length > 0 && <Facts title="⭐ Нові зірки на карті" facts={grown} onOpen={fact => { setOpen(fact); setView({ name: "map" }); }} />}
          {closer.length > 0 && <Facts title="☆ Майже знаю" facts={closer} onOpen={fact => { setOpen(fact); setView({ name: "map" }); }} />}
          {view.missed.length > 0 && <Facts title="🔁 Ці скоро повторимо" facts={view.missed} onOpen={fact => { setOpen(fact); setView({ name: "map" }); }} />}
          {!grown.length && <p className="rounded-2xl bg-surface-alt px-4 py-3 text-sm">Зірка спалахує ★, коли згадуєш приклад у різні дні. Так він лишається в пам’яті надовго.</p>}
        </div>
        {waiting && <Waiting />}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={start} className={MAIN}>Ще раунд</button>
          <button type="button" onClick={() => setView({ name: "map" })} className="min-h-14 rounded-2xl border-2 border-line bg-surface px-6 text-base font-bold">До карти</button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pt-5 pb-28 sm:px-6">
      <Link href={back.href} className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-muted underline">{back.label}</Link>
      <h1 className="text-2xl">Таблиця множення</h1>
      <p className="mt-1 mb-4 text-sm text-muted">Грай короткі раунди й запалюй зірки. Торкнись числа на карті, щоб побачити, як його порахувати.</p>
      {!initial && <p className="mb-4 rounded-2xl bg-surface-alt px-4 py-3 text-sm">Карта зараз не завантажилась. Грати можна: відповіді збережуться.</p>}
      {waiting && <Waiting />}
      <div className="grid gap-5 min-[900px]:grid-cols-[1.25fr_1fr] min-[900px]:grid-rows-[auto_1fr] min-[900px]:items-start">
        <section aria-label="Зоряна карта" className="rounded-3xl bg-[#1b1830] p-3 text-white sm:p-5 min-[900px]:row-span-2">
          <div className="mb-3 flex items-end justify-between gap-3 px-1">
            <div><p className="text-xs text-white/75">Твоя карта</p><p className="font-display text-lg font-bold">{map.name}</p></div>
            <p className="text-right text-sm"><b className="text-[#ffc53d]">★ {learned}</b> з 36{almost > 0 && <span className="block text-xs text-white/80">☆ майже: {almost}</span>}</p>
          </div>
          <div className="grid grid-cols-[1.4rem_repeat(8,minmax(0,1fr))] gap-1 sm:grid-cols-[2rem_repeat(8,minmax(0,1fr))] sm:gap-1.5">
            <span />
            {NUMBERS.map(n => <span key={n} className="text-center text-sm font-bold text-white/80" aria-hidden="true">{n}</span>)}
            {NUMBERS.map(a => (
              <div key={a} className="contents">
                <span className="flex items-center justify-center text-sm font-bold text-white/80" aria-hidden="true">{a}</span>
                {NUMBERS.map(b => {
                  const level = starLevel(progress.facts[factKey(a, b)]);
                  const faded = table !== null && a !== table && b !== table;
                  const selected = open?.a === a && open.b === b;
                  return (
                    <button key={b} type="button" onClick={() => setOpen({ a, b })} aria-pressed={selected} aria-label={`${a} на ${b}: ${a * b}, ${LEVEL_NAME[level]}`}
                      className={`flex min-h-11 flex-col items-center justify-center rounded-xl leading-none transition-transform active:scale-95 sm:min-h-14 ${CELL[level]} ${faded ? "opacity-35" : ""} ${selected ? "ring-3 ring-white" : ""}`}>
                      <span className="text-[14px]" aria-hidden="true">{STAR[level]}</span>
                      <span className="text-[15px] font-bold sm:text-[17px]">{a * b}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-white/80"><span>✦ ще не було</span><span>☆ вчимо</span><span className="text-[#ffd873]">☆ майже</span><span>★ знаю</span><span className="rounded bg-[#ffc53d] px-1.5 text-[#1b1830]">★ миттєво</span></p>
          {map.next && <p className="mt-2 px-1 text-xs text-white/80">Ще {map.next[0] - learned} {plural(map.next[0] - learned)}, і карта стане «{map.next[1]}».</p>}
        </section>

        <section aria-label="Раунд" className="max-[899px]:order-first rounded-3xl border border-line bg-surface p-5">
            <div className="flex items-center gap-4">
              <Vohnyk mood={progress.rounds ? "wink" : "joy"} className="h-16 w-16 flex-none" />
              <p className="text-sm">{progress.rounds ? "10 запитань. Спершу те, що час повторити." : "10 запитань. Перші раунди покажуть, що вже вмієш."}</p>
            </div>
            <button type="button" onClick={start} className={`${MAIN} mt-4 w-full`}>{table === null ? "Грати" : `Грати: таблиця на ${table}`}</button>
            <fieldset className="mt-4">
              <legend className="mb-2 text-sm font-bold">Що тренуємо</legend>
              <div className="flex flex-wrap gap-2">
                {[null, ...NUMBERS].map(n => (
                  <button key={n ?? "all"} type="button" aria-pressed={table === n} onClick={() => setTable(n)}
                    className={`min-h-12 min-w-12 rounded-2xl border-2 px-3 text-sm font-bold ${table === n ? "border-primary bg-primary/15" : "border-line bg-surface"}`}>{n === null ? "Усе" : `×${n}`}</button>
                ))}
              </div>
            </fieldset>
          </section>
          {open && <FactCard a={open.a} b={open.b} onClose={() => setOpen(null)} />}
      </div>
    </main>
  );
}

export const plural = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "зірка" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "зірки" : "зірок");

export function Waiting() {
  return <p role="status" className="mb-4 rounded-2xl bg-surface-alt px-4 py-3 text-sm">Немає зв’язку. Відповіді чекають на цьому пристрої й збережуться самі.</p>;
}

function Facts({ title, facts, onOpen }: { title: string; facts: Fact[]; onOpen: (fact: Fact) => void }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <h2 className="mb-2 text-base">{title}</h2>
      <div className="flex flex-wrap gap-2">{facts.map(fact => <button key={fact.key} type="button" onClick={() => onOpen(fact)} className="min-h-12 rounded-xl bg-surface-alt px-3 text-base font-bold">{fact.a} · {fact.b} = {fact.a * fact.b}</button>)}</div>
    </section>
  );
}

function FactCard({ a, b, onClose }: { a: number; b: number; onClose: () => void }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest" }); }, [a, b]);
  return (
    <section ref={box} aria-label={`${a} на ${b}`} aria-live="polite" className="scroll-mb-24 rounded-3xl border-2 border-sun bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="font-display text-2xl font-bold">{a} · {b} = {a * b}</p>
        <button type="button" onClick={onClose} aria-label="Закрити" className="-mt-2 -mr-2 min-h-12 min-w-12 rounded-full text-xl">✕</button>
      </div>
      <FactPicture a={a} b={b} className="my-3 max-h-44 w-full" />
      {trick(a, b).map(line => <p key={line} className="text-sm">{glue(line)}</p>)}
      <p className="mt-2 text-sm text-muted">Навпаки: {a * b} : {a} = {b}</p>
    </section>
  );
}
