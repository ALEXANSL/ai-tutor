"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { saveLanguageTrainerAction } from "@/app/actions/trainer";
import { Vohnyk } from "@/components/brand/Vohnyk";
import type { HandbookStatus } from "@/lib/handbook";
import { applyLanguage, buildLanguageRound, emptyLanguage, findRule, ruleLevel, rulesKnown, type LanguageAnswer, type LanguageProgress, type LanguageQuestion, type RuleLevel } from "@/lib/language-trainer";
import { mapName } from "@/lib/times-trainer";
import { RULE_SECTIONS, RULES, type SpellingRule } from "@/lib/ukr-rules";
import { LanguageRound } from "./LanguageRound";
import { MAIN, plural, Waiting } from "./TimesTrainer";
import { useTrainerSync } from "./useTrainerSync";

const LEVEL: Record<RuleLevel, { star: string; name: string; tone: string }> = {
  off: { star: "✦", name: "ще не грали", tone: "bg-white/5 text-white/75" },
  dim: { star: "☆", name: "вчимо", tone: "bg-white/15 text-white" },
  glow: { star: "☆", name: "майже знаю", tone: "bg-white/15 text-[#ffd873] ring-1 ring-inset ring-[#ffc53d]/70" },
  bright: { star: "★", name: "знаю", tone: "bg-[#ffc53d]/30 text-[#ffe3a0]" },
  gold: { star: "★", name: "пам’ятаю міцно", tone: "bg-[#ffc53d] text-[#1b1830]" },
};
const cardHref = (rule: SpellingRule) => `/handbook/ukrainian?card=${rule.card}`;
/** The map names come from a map of 36 stars; here a star is a rule. */
const scaled = (known: number) => Math.floor((known * 36) / RULES.length);
type View = { name: "map" } | { name: "round"; id: string; questions: LanguageQuestion[]; before: LanguageProgress } | { name: "result"; before: LanguageProgress; missed: LanguageQuestion[]; right: number; total: number };

/** D-259: the map of rules, the round and its result. */
export function LanguageTrainer({ childId, today, initial, statuses, startWith, back }: { childId: string; today: string; initial: LanguageProgress | null; statuses: Record<string, HandbookStatus> | null; startWith: string | null; back: { href: string; label: string } }) {
  const [progress, setProgress] = useState<LanguageProgress>(initial ?? emptyLanguage());
  const [view, setView] = useState<View>({ name: "map" });
  const [chosen, setChosen] = useState<SpellingRule | null>(findRule(startWith));
  const { send, waiting } = useTrainerSync<LanguageProgress, LanguageAnswer>(`trainer-ukrainian:${childId}`, saveLanguageTrainerAction, setProgress);

  useEffect(() => { if (view.name !== "map") window.scrollTo(0, 0); }, [view]);
  const start = () => setView({ name: "round", id: crypto.randomUUID(), questions: buildLanguageRound(progress, today, chosen, statuses), before: progress });
  const choose = (rule: SpellingRule | null) => { setChosen(rule); window.scrollTo({ top: 0 }); };
  const round = view.name === "round" ? view.id : undefined;
  const record = useCallback((answers: LanguageAnswer[], finished: boolean) => {
    setProgress(current => applyLanguage(current, answers, today, finished, round));
    send(answers, finished, round);
  }, [send, today, round]);

  if (view.name === "round") {
    return <LanguageRound key={view.id} questions={view.questions} onAnswers={record} onExit={() => setView({ name: "map" })}
      onFinish={(missed, right, total) => setView({ name: "result", before: view.before, missed, right, total })} />;
  }

  if (view.name === "result") {
    const grown = RULES.filter(rule => (progress.rules[rule.id]?.box ?? 0) > (view.before.rules[rule.id]?.box ?? 0));
    const repeat = [...new Set(view.missed.map(q => q.word.rule))];
    return (
      <main className="mx-auto max-w-2xl px-5 pt-6 pb-28 text-center">
        <Vohnyk mood="joy" className="trainer-pop mx-auto h-28 w-28" />
        <h1 className="mt-3 text-2xl">Раунд завершено!</h1>
        <p className="mt-2 text-base">Одразу правильно: <b>{view.right} з {view.total}</b></p>
        <div className="mt-5 grid gap-3 text-left">
          {grown.length > 0 && <section className="rounded-2xl border border-line bg-surface p-4"><h2 className="mb-2 text-base">⭐ Зірки стали яскравіші</h2><ul className="space-y-1.5">{grown.map(rule => { const { star, name } = LEVEL[ruleLevel(progress.rules[rule.id])]; return <li key={rule.id} className="flex justify-between gap-3 text-base"><b>{rule.title}</b><span className="flex-none text-sm text-muted">{star} {name}</span></li>; })}</ul></section>}
          {repeat.length > 0 && (
            <section className="rounded-2xl border border-line bg-surface p-4">
              <h2 className="mb-2 text-base">🔁 Це скоро повторимо</h2>
              <ul className="mb-3 space-y-1 text-base">{view.missed.map(q => <li key={q.word.key}>{q.word.full}</li>)}</ul>
              <div className="flex flex-wrap gap-2">{repeat.map(rule => <Link key={rule.id} href={cardHref(rule)} className="inline-flex min-h-12 items-center rounded-xl bg-surface-alt px-3 text-sm font-bold">📒 {rule.title}</Link>)}</div>
            </section>
          )}
          <p className="rounded-2xl bg-surface-alt px-4 py-3 text-sm">Зірка спалахує ★, коли правило виходить у різні дні й на різних словах.</p>
        </div>
        {waiting && <Waiting />}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={start} className={MAIN}>Ще раунд</button>
          <button type="button" onClick={() => setView({ name: "map" })} className="min-h-14 rounded-2xl border-2 border-line bg-surface px-6 text-base font-bold">До карти</button>
        </div>
      </main>
    );
  }

  const known = rulesKnown(progress), map = mapName(scaled(known));
  return (
    <main className="mx-auto max-w-6xl px-4 pt-5 pb-28 sm:px-6">
      <Link href={back.href} className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-muted underline">{back.label}</Link>
      <h1 className="text-2xl">Тренажер правопису</h1>
      <p className="mt-1 mb-4 text-sm text-muted">Грай короткі раунди: кожна зірка на карті це одне правило.</p>
      {!initial && <p className="mb-4 rounded-2xl bg-surface-alt px-4 py-3 text-sm">Карта зараз не завантажилась. Грати можна: відповіді збережуться.</p>}
      {waiting && <Waiting />}
      <div className="grid gap-5 min-[900px]:grid-cols-[1.6fr_1fr] min-[900px]:items-start">
        <section aria-label="Карта правил" className="rounded-3xl bg-[#1b1830] p-4 text-white sm:p-5">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div><p className="text-xs text-white/75">Твоя карта</p><p className="font-display text-lg font-bold">{map.name}</p></div>
            <p className="text-sm"><b className="text-[#ffc53d]">★ {known}</b> з {RULES.length}</p>
          </div>
          {RULE_SECTIONS.map(section => (
            <div key={section.id} className="mt-4">
              <h2 className="mb-2 text-sm text-white/85">{section.title}</h2>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {RULES.filter(rule => rule.section === section.id).map(rule => {
                  const { star, name, tone } = LEVEL[ruleLevel(progress.rules[rule.id])];
                  const ahead = statuses?.[rule.card] === "ahead";
                  return (
                    <li key={rule.id} className="min-w-0">
                      <button type="button" aria-pressed={chosen === rule} onClick={() => choose(chosen === rule ? null : rule)}
                        className={`flex h-full min-h-16 w-full items-start gap-2 rounded-xl px-3 py-2.5 text-left transition-transform active:scale-[.98] ${tone} ${chosen === rule ? "ring-3 ring-white" : ""}`}>
                        <span className="text-base leading-tight" aria-hidden="true">{star}</span>
                        <span className="min-w-0"><b className="block text-[15px] leading-tight">{rule.title}</b><span className="sr-only">, {name}</span>{ahead && <span className="mt-1 block text-xs opacity-90">→ Попереду</span>}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/85"><span>✦ ще не грали</span><span>☆ вчимо</span><span className="text-[#ffd873]">☆ майже</span><span>★ знаю</span><span className="rounded bg-[#ffc53d] px-1.5 text-[#1b1830]">★ міцно</span></p>
          {known === 0 && <p className="mt-2 text-xs text-white/85">Перша {plural(1)} спалахне, коли те саме правило вийде у різні дні.</p>}
        </section>

        <section aria-label="Раунд" className="max-[899px]:order-first rounded-3xl border border-line bg-surface p-5 min-[900px]:sticky min-[900px]:top-4">
          <div className="flex items-center gap-4">
            <Vohnyk mood={progress.rounds ? "wink" : "joy"} className="h-16 w-16 flex-none" />
            <p className="text-sm">{chosen ? "10 слів на одне правило." : "10 слів на різні правила. Нові теми додаються, коли їх починають у школі."}</p>
          </div>
          <button type="button" onClick={start} className={`${MAIN} mt-4 w-full`}>{chosen ? `Грати: ${chosen.title}` : "Грати"}</button>
          {chosen ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href={cardHref(chosen)} className="inline-flex min-h-12 items-center rounded-2xl border-2 border-line px-4 text-sm font-bold">📒 Правило</Link>
              <button type="button" onClick={() => choose(null)} className="min-h-12 rounded-2xl border-2 border-line px-4 text-sm font-bold">Усі правила</button>
            </div>
          ) : <p className="mt-3 text-sm text-muted">Хочеш одне правило? Торкнись його на карті.</p>}
        </section>
      </div>
    </main>
  );
}
