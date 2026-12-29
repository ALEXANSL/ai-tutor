"use client";
import { useState, type ReactNode } from "react";
import { PROMO_WISHES_MAX, type Kind, type Promo, type PromoRun, type PromoStep } from "@/lib/youtube-growth/contracts";
import type { LinkTo } from "../dashboard/Videos";
import { Field, Note, button, card, field, mainButton } from "../ui";
import { Checked, Failed, Loading, Out, Progress, Sources, usd, useTeam } from "./shared";

/** Who does what, what they may see and when the work counts as done (docs/marketing/team.md). */
const TEAM = [
  ["Дослідник попиту", "Шукає, що питають глядачі, і перевіряє факти", "Відкритий інтернет", "Кожен факт має знайдене посилання"],
  ["Стратег", "Обирає теми, відео для кращої подачі та місця для поширення", "Наші назви відео, теми й рішення", "Кожна дія має причину й перевірку"],
  ["Редактор", "Пише назви, завдання для обкладинок і дописи", "План стратега", "Готовий текст, що проходить нашу перевірку"],
  ["Рецензент", "Інший ШІ: перевіряє факти, правила й обіцянки", "План, назви відео та інтернет", "Немає серйозних зауважень або є чесна позначка"],
] as const;
const STEPS: Record<PromoStep, string> = { research: "Дослідник шукає, що питають глядачі", strategy: "Стратег обирає, що робити", editing: "Редактор пише тексти", review: "Рецензент перевіряє план", fix: "Редактор виправляє зауваження", recheck: "Рецензент перевіряє виправлене" };

export function PromoTeam({ kind, when, link }: { kind: Kind; when: (iso: string) => string; link: LinkTo }) {
  const { data: promo, error, busy, said, status, working, load, send } = useTeam<Promo>(`${kind}/promo`), [wishes, setWishes] = useState("");
  if (!promo) return <Loading error={error} retry={() => void load()} />;
  const { latest } = promo, shown = latest?.state === "ready" ? latest : promo.previous;
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <p className="text-sm text-p-muted">Чотири ШІ-агенти готують план просування: нові теми, кращі назви й обкладинки, місця, де поділитися. На YouTube вони нічого не змінюють.</p>
    <Failed run={latest} />
    {working ? <Progress run={latest!} names={STEPS} /> : <form className={`${card} grid grid-cols-1 gap-3`} onSubmit={e => { e.preventDefault(); void send(`${kind}/promo`, { wishes }, "start", ""); }}>
      <h2 className="text-lg font-bold">{shown ? "Новий план" : "Зібрати план просування"}</h2>
      <Field label="Побажання, якщо є (без імен і приватних даних)"><textarea className={`${field} min-h-20 py-2`} maxLength={PROMO_WISHES_MAX} value={wishes} onChange={e => setWishes(e.target.value)} placeholder="Наприклад: більше уваги математиці перед другим семестром" /></Field>
      <div className="flex flex-wrap items-center gap-3"><button className={mainButton} disabled={!!busy}>{busy === "start" ? "Запускаємо…" : "Зібрати план · близько 0,5–1 $"}</button><span className="text-[13px] text-p-muted">Кілька хвилин. Після витрачених 1 $ нових кроків немає.</span></div>
    </form>}
    {error && <p role="alert" className="text-sm font-bold">⚠ {error}</p>}
    <div ref={status} tabIndex={-1} role="status" className="outline-none">{said && <Note tone="ok" title="Готово">{said}</Note>}</div>
    {shown && <Plan run={shown} when={when} link={link} busy={busy} onTake={(item, index) => void send(`${kind}/promo/take`, { run: shown.id, item, index }, `${item}:${index}`, item === "topic" ? "Тему додано до «Тем» як чернетку." : "Пропозицію додано до «Рішень» як чернетку.")} />}
    <details className={card}><summary className="min-h-11 cursor-pointer content-center font-bold">Хто в команді</summary>
      <ul className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">{TEAM.map(([name, does, sees, done]) => <li key={name} className="text-sm"><b>{name}.</b> {does}.<br /><span className="text-p-muted">Бачить: {sees.toLowerCase()}. Готово, коли: {done[0]!.toLowerCase()}{done.slice(1)}.</span></li>)}</ul>
      <p className="mt-3 text-[13px] text-p-muted">Навичка команди: версія {promo.skill}. Перегляди й інші числа YouTube агенти не бачать. Код команди розробляють і перевіряють Claude та Codex.</p>
    </details>
  </div>;
}

function Plan({ run, when, link, busy, onTake }: { run: PromoRun; when: (iso: string) => string; link: LinkTo; busy: string; onTake: (item: "topic" | "video", index: number) => void }) {
  const plan = run.plan!, empty = !plan.topics.length && !plan.videos.length && !plan.posts.length;
  const move = (item: "topic" | "video", i: number, label: string) => run.taken.includes(`${item}:${i}`)
    ? <p className="text-sm font-bold">✓ Перенесено. <a {...link({ tab: item === "topic" ? "topics" : "decisions", video: "", topic: "" })} className="inline-flex min-h-11 items-center text-p-primary">Відкрити «{item === "topic" ? "Теми" : "Рішення"}»</a></p>
    : <div><button type="button" className={button} disabled={!!busy} onClick={() => onTake(item, i)}>{busy === `${item}:${i}` ? "Переносимо…" : label}</button></div>;
  return <section className="grid min-w-0 grid-cols-1 gap-4 break-words" aria-label="План просування">
    <div><h2 className="text-xl font-bold">План просування</h2><p className="text-[13px] text-p-muted">{when(run.at)} · витрачено {usd(run.spentUsd)} · навичка, версія {run.skill}</p></div>
    {plan.summary && <p>{plan.summary}</p>}
    <Checked run={run} />
    {empty && <p className={`${card} text-sm`}>Цього разу команда не знайшла пропозицій, які пройшли перевірку. Уточни побажання й спробуй ще раз.</p>}
    {plan.topics.length > 0 && <Group title="Нові теми">{plan.topics.map((t, i) => <article key={i} className={`${card} grid gap-2`}><h4 className="font-bold">{t.title}</h4><p className="text-sm">{t.why}</p>
      <p className="text-sm text-p-muted">Шукають: «{t.query}». Для кого: {t.audience}.</p>{t.source && <Out url={t.source}>Джерело</Out>}{move("topic", i, "Додати в «Теми»")}</article>)}</Group>}
    {plan.videos.length > 0 && <Group title="Краща подача наших відео">{plan.videos.map((v, i) => <article key={v.videoId} className={`${card} grid gap-2`}><h4 className="font-bold">{v.field === "title" ? "Назва" : "Обкладинка"}: «{v.current}»</h4>
      {v.field === "title" ? <ul className="grid list-disc gap-1 pl-5">{v.titles.map(x => <li key={x}>{x}</li>)}</ul> : <p>{v.brief}</p>}<p className="text-sm">{v.why}</p><p className="text-sm text-p-muted">Перевірка через 28 днів: {v.check}</p>{move("video", i, "Додати в «Рішення»")}</article>)}</Group>}
    {plan.posts.length > 0 && <Group title="Де поділитися">{plan.posts.map((p, i) => <article key={i} className={`${card} grid gap-2`}><h4 className="font-bold">{p.place}</h4><p className="text-sm">{p.why}</p><p className="rounded-xl bg-p-bg p-3 whitespace-pre-line">{postText(p)}</p><Copy text={postText(p)} /></article>)}</Group>}
    {!run.sources.length && <p className="text-sm text-p-muted">Пошук в інтернеті цього разу не дав джерел, тому план спирається лише на наші відео.</p>}
    <Sources run={run} />
  </section>;
}
const postText = (p: { text: string; videoId: string | null }) => p.videoId ? `${p.text}\nhttps://youtu.be/${p.videoId}` : p.text;
const Group = ({ title, children }: { title: string; children: ReactNode }) => <div className="grid min-w-0 grid-cols-1 gap-3"><h3 className="text-lg font-bold">{title}</h3>{children}</div>;
function Copy({ text }: { text: string }) {
  const [state, setState] = useState<"" | "ok" | "bad">("");
  return <div className="flex flex-wrap items-center gap-3"><button type="button" className={button} onClick={() => void navigator.clipboard.writeText(text).then(() => setState("ok"), () => setState("bad"))}>Скопіювати допис</button><span role="status" className="text-sm">{state === "ok" ? "Скопійовано." : state === "bad" ? "Не вдалося. Виділи текст і скопіюй вручну." : ""}</span></div>;
}
