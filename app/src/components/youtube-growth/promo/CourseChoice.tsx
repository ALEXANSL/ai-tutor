"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PROMO_WISHES_MAX, courseUsd, type CourseChoices, type CourseIdea, type CoursePrice, type CourseRun, type PromoStep } from "@/lib/youtube-growth/contracts";
import { Field, button, card, field, mainButton } from "../ui";
import { Checked, Failed, Loading, Out, Progress, Sources, usd, useTeam } from "./shared";

const STEPS: Partial<Record<PromoStep, string>> = { research: "Дослідник шукає, які навички потрібні дорослим", strategy: "Продакт порівнює теми з нашими курсами", review: "Рецензент перевіряє порівняння", fix: "Продакт виправляє зауваження", recheck: "Рецензент перевіряє виправлене" };
const PATH = "adult/promo/courses";

/** D-263: which adult course to make next. Choosing opens a filled-in form in the Studio; nothing is made by itself. */
export function CourseChoice({ when }: { when: (iso: string) => string }) {
  const { data, error, busy, working, load, post, send } = useTeam<CourseChoices>(PATH), [wishes, setWishes] = useState(""), router = useRouter();
  // The button keeps saying «Відкриваємо…» until the Studio is really on the screen.
  const [opening, go] = useTransition(), [chosen, setChosen] = useState("");
  if (!data) return <Loading error={error} retry={() => void load()} />;
  const { latest } = data, shown = latest?.state === "ready" ? latest : data.previous;
  const draft = async (run: string, index: number) => { setChosen(`course:${index}`); const made = await post<{ href: string }>(`${PATH}/draft`, { run, index }, `course:${index}`); if (made) go(() => router.push(made.href)); };
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <p className="text-sm text-p-muted">Команда порівнює 3–5 вузьких практичних курсів: кому потрібен, що людина зробить у кінці, чого бракує в наших курсах і скільки коштуватиме. Сам курс вона не запускає.</p>
    <Failed run={latest} />
    {working ? <Progress run={latest!} names={STEPS} /> : <form className={`${card} grid grid-cols-1 gap-3`} onSubmit={e => { e.preventDefault(); void send(PATH, { wishes }, "start", ""); }}>
      <h2 className="text-lg font-bold">{shown ? "Нове порівняння" : "Обрати наступний курс"}</h2>
      <Field label="Побажання, якщо є (без імен і приватних даних)"><textarea className={`${field} min-h-20 py-2`} maxLength={PROMO_WISHES_MAX} value={wishes} onChange={e => setWishes(e.target.value)} placeholder="Наприклад: для малого бізнесу, результат за один вечір" /></Field>
      <div className="flex flex-wrap items-center gap-3"><button className={mainButton} disabled={!!busy}>{busy === "start" ? "Запускаємо…" : "Порівняти курси · близько 0,5–1 $"}</button><span className="text-[13px] text-p-muted">Кілька хвилин. Після витрачених 1 $ нових кроків немає.</span></div>
    </form>}
    {error && <p role="alert" className="text-sm font-bold">⚠ {error}</p>}
    {shown && <Comparison run={shown} when={when} busy={busy || (opening ? chosen : "")} onDraft={index => void draft(shown.id, index)} />}
  </div>;
}

function Comparison({ run, when, busy, onDraft }: { run: CourseRun; when: (iso: string) => string; busy: string; onDraft: (index: number) => void }) {
  const { summary, ideas } = run.plan!, price = run.price;
  return <section className="grid min-w-0 grid-cols-1 gap-4 break-words" aria-label="Порівняння курсів">
    <div><h2 className="text-xl font-bold">Які курси робити далі</h2><p className="text-[13px] text-p-muted">{when(run.at)} · витрачено {usd(run.spentUsd)} · навичка, версія {run.skill}</p></div>
    {summary && <p>{summary}</p>}
    <Checked run={run} />
    {!ideas.length && <p className={`${card} text-sm`}>Цього разу жодна тема не пройшла перевірку. Уточни побажання й спробуй ще раз.</p>}
    {price && ideas.length > 0 && <p className="text-sm text-p-muted">{price.modules ? `Ціну рахує застосунок: модуль наших українських курсів коштував у середньому ${usd(price.moduleUsd)} (виміряно на ${price.modules} модулях, разом з озвученням).` : `Повних витрат готового курсу ще немає, тому ціна приблизна: ${usd(price.moduleUsd)} за модуль.`}</p>}
    {ideas.length > 0 && <ol className="grid min-w-0 grid-cols-1 gap-4">{ideas.map((idea, i) => <li key={i}><Idea idea={idea} place={i + 1} price={price} taken={run.taken.includes(`course:${i}`)} busy={busy} working={busy === `course:${i}`} onDraft={() => onDraft(i)} /></li>)}</ol>}
    <Sources run={run} />
  </section>;
}

function Idea({ idea, place, price, taken, busy, working, onDraft }: { idea: CourseIdea; place: number; price: CoursePrice | null; taken: boolean; busy: string; working: boolean; onDraft: () => void }) {
  return <article className={`${card} grid gap-3`}>
    <div><h3 className="text-lg font-bold">{place}. {idea.title}</h3><p className="text-sm font-bold">{idea.modules.length} {idea.modules.length === 4 ? "модулі" : "модулів"} по 20–28 хвилин{price && ` · орієнтовно ${courseUsd(price, idea.modules.length)} $`}</p></div>
    <dl className="grid gap-2 text-sm">{([["Готовий результат", idea.outcome], ["Для кого", idea.audience], ["Інструмент", idea.tool], ["Чого немає в наших курсах", idea.gap], ["Чому зараз", idea.why], ["Чому це місце в черзі", idea.order]] as const).map(([name, value]) => <div key={name}><dt className="font-bold">{name}</dt><dd>{value}</dd></div>)}</dl>
    {idea.source ? <Out url={idea.source}>Джерело</Out> : <p className="text-sm font-bold">⚠ Без джерела: попит на цю тему є припущенням команди.</p>}
    <details><summary className="min-h-11 cursor-pointer content-center text-sm font-bold">Модулі, приклад і ризик</summary>
      <ol className="mt-1 grid list-decimal gap-1 pl-5 text-sm">{idea.modules.map((m, i) => <li key={i}>{m}</li>)}</ol><p className="mt-2 text-sm"><b>Приклад:</b> {idea.example}</p><p className="mt-2 text-sm"><b>Ризик:</b> {idea.risk}</p></details>
    <div className="flex flex-wrap items-center gap-3"><button type="button" className={taken ? button : mainButton} disabled={!!busy} onClick={onDraft}>{working ? "Відкриваємо…" : taken ? "Відкрити чернетку" : "Створити чернетку курсу"}</button><span className="text-[13px] text-p-muted">Безкоштовно. Відкриється заповнена форма Майстерні, запускаєш курс сам.</span></div>
  </article>;
}
