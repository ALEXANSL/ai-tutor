"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { PROMO_WISHES_MAX, type Kind, type Promo, type PromoRun, type PromoStep } from "@/lib/youtube-growth/contracts";
import { ask } from "../api";
import type { LinkTo } from "../dashboard/Videos";
import { Field, Note, button, card, field, mainButton } from "../ui";

/** Who does what, what they may see and when the work counts as done (docs/marketing/team.md). */
const TEAM = [
  ["Дослідник попиту", "Шукає, що питають глядачі, і перевіряє факти", "Відкритий інтернет", "Кожен факт має знайдене посилання"],
  ["Стратег", "Обирає теми, відео для кращої подачі та місця для поширення", "Наші назви відео, теми й рішення", "Кожна дія має причину й перевірку"],
  ["Редактор", "Пише назви, завдання для обкладинок і дописи", "План стратега", "Готовий текст, що проходить нашу перевірку"],
  ["Рецензент", "Інший ШІ: перевіряє факти, правила й обіцянки", "План, назви відео та інтернет", "Немає серйозних зауважень або є чесна позначка"],
] as const;
const STEPS: Record<PromoStep, string> = { research: "Дослідник шукає, що питають глядачі", strategy: "Стратег обирає, що робити", editing: "Редактор пише тексти", review: "Рецензент перевіряє план", fix: "Редактор виправляє зауваження", recheck: "Рецензент перевіряє виправлене" };
const ORDER: PromoStep[] = ["research", "strategy", "editing", "review", "fix", "recheck"];
const FAILED = { budget: "Місячний ліміт на ШІ вичерпано. Збільш його в «Налаштуваннях» або зачекай до нового місяця.", money: "У провайдера ШІ закінчилися гроші на рахунку. Поповни його й запусти команду знову.", limit: "Уже дослідження коштувало 1 $ або більше, тому далі команда не пішла. Наступний запуск почнеться спочатку.", failed: "ШІ-сервіс не відповів. Запусти команду ще раз трохи пізніше." };
const CHECK = {
  passed: ["ok", "Перевірено", "Рецензент не має серйозних зауважень."], fixed: ["warn", "Виправлено, але не перевірено вдруге", "Редактор врахував зауваження рецензента. Прочитай тексти перед використанням."],
  open: ["warn", "Є зауваження", "Рецензент знайшов те, що команда не змогла виправити сама."], none: ["warn", "Не перевірено", "Рецензент не спрацював або витрати дійшли до 1 $. Прочитай план уважно."],
} as const;
const usd = (n: number) => `${n.toLocaleString("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const POLL_MS = 6000;

export function PromoTeam({ kind, when, link }: { kind: Kind; when: (iso: string) => string; link: LinkTo }) {
  const [promo, setPromo] = useState<Promo | null>(null), [error, setError] = useState(""), [wishes, setWishes] = useState(""), [busy, setBusy] = useState(""), [said, setSaid] = useState(""), status = useRef<HTMLDivElement>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    const a = await ask<Promo>(`${kind}/promo`, { signal }).catch(() => null);
    if (!a || signal?.aborted) return;
    if (a.ok) { setPromo(a.data); setError(""); } else setError(a.message);
  }, [kind]);
  useEffect(() => { const c = new AbortController(); void Promise.resolve().then(() => load(c.signal)); return () => c.abort(); }, [load]);
  const working = promo?.latest?.state === "working";
  useEffect(() => {
    if (!working) return;
    const c = new AbortController(), timer = setInterval(() => { if (!document.hidden) void load(c.signal); }, POLL_MS);
    return () => { clearInterval(timer); c.abort(); };
  }, [working, load]);
  async function send(path: string, body: object, name: string, text: string) {
    setBusy(name); setError(""); setSaid("");
    const a = await ask<Promo>(`${kind}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy("");
    if (a?.ok) { setPromo(a.data); setSaid(text); requestAnimationFrame(() => status.current?.focus()); } else { setError(a?.message ?? "Немає зв’язку із застосунком."); if (a?.code === "already_running") void load(); }
  }
  if (!promo) return error ? <Note tone="bad" title="Розділ не прочитався" action={<button type="button" className={button} onClick={() => void load()}>Спробувати ще раз</button>}>{error}</Note> : <p role="status" aria-busy="true">Завантажуємо…</p>;
  const { latest } = promo, shown = latest?.state === "ready" ? latest : promo.previous;
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <p className="text-sm text-p-muted">Чотири ШІ-агенти готують план просування: нові теми, кращі назви й обкладинки, місця, де поділитися. На YouTube вони нічого не змінюють.</p>
    {latest?.state === "failed" && <Note tone="bad" title="Команда не закінчила план">{FAILED[latest.error ?? "failed"]}{latest.spentUsd > 0 && ` Уже витрачено ${usd(latest.spentUsd)}.`}</Note>}
    {working ? <Progress run={latest!} /> : <form className={`${card} grid grid-cols-1 gap-3`} onSubmit={e => { e.preventDefault(); void send("promo", { wishes }, "start", ""); }}>
      <h2 className="text-lg font-bold">{shown ? "Новий план" : "Зібрати план просування"}</h2>
      <Field label="Побажання, якщо є (без імен і приватних даних)"><textarea className={`${field} min-h-20 py-2`} maxLength={PROMO_WISHES_MAX} value={wishes} onChange={e => setWishes(e.target.value)} placeholder="Наприклад: більше уваги математиці перед другим семестром" /></Field>
      <div className="flex flex-wrap items-center gap-3"><button className={mainButton} disabled={!!busy}>{busy === "start" ? "Запускаємо…" : "Зібрати план · близько 0,5–1 $"}</button><span className="text-[13px] text-p-muted">Кілька хвилин. Після витрачених 1 $ нових кроків немає.</span></div>
    </form>}
    {error && <p role="alert" className="text-sm font-bold">⚠ {error}</p>}
    <div ref={status} tabIndex={-1} role="status" className="outline-none">{said && <Note tone="ok" title="Готово">{said}</Note>}</div>
    {shown && <Plan run={shown} when={when} link={link} busy={busy} onTake={(item, index) => void send("promo/take", { run: shown.id, item, index }, `${item}:${index}`, item === "topic" ? "Тему додано до «Тем» як чернетку." : "Пропозицію додано до «Рішень» як чернетку.")} />}
    <details className={card}><summary className="min-h-11 cursor-pointer content-center font-bold">Хто в команді</summary>
      <ul className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">{TEAM.map(([name, does, sees, done]) => <li key={name} className="text-sm"><b>{name}.</b> {does}.<br /><span className="text-p-muted">Бачить: {sees.toLowerCase()}. Готово, коли: {done[0]!.toLowerCase()}{done.slice(1)}.</span></li>)}</ul>
      <p className="mt-3 text-[13px] text-p-muted">Навичка команди: версія {promo.skill}. Перегляди й інші числа YouTube агенти не бачать. Код команди розробляють і перевіряють Claude та Codex.</p>
    </details>
  </div>;
}

function Progress({ run }: { run: PromoRun }) {
  const now = ORDER.indexOf(run.step), steps = ORDER.filter((s, i) => i < 4 || i <= now);
  return <section className={card} aria-label="Робота команди"><h2 className="text-lg font-bold">Команда працює</h2>
    <p role="status" className="text-sm">{STEPS[run.step]}. Сторінку можна закрити, робота триватиме.</p>
    <ol className="mt-3 grid gap-2 text-sm">{steps.map(s => { const i = ORDER.indexOf(s); return <li key={s} aria-current={i === now ? "step" : undefined} className={i === now ? "font-bold" : i > now ? "text-p-muted" : ""}><span aria-hidden="true">{i < now ? "✓" : i === now ? "●" : "○"}</span> {STEPS[s]}{i < now && <span className="sr-only"> (зроблено)</span>}</li>; })}</ol>
    {run.spentUsd > 0 && <p className="mt-3 text-[13px] text-p-muted">Витрачено {usd(run.spentUsd)}.</p>}
  </section>;
}

function Plan({ run, when, link, busy, onTake }: { run: PromoRun; when: (iso: string) => string; link: LinkTo; busy: string; onTake: (item: "topic" | "video", index: number) => void }) {
  const plan = run.plan!, [tone, title, text] = CHECK[run.check ?? "none"], empty = !plan.topics.length && !plan.videos.length && !plan.posts.length;
  const move = (item: "topic" | "video", i: number, label: string) => run.taken.includes(`${item}:${i}`)
    ? <p className="text-sm font-bold">✓ Перенесено. <a {...link({ tab: item === "topic" ? "topics" : "decisions", video: "", topic: "" })} className="inline-flex min-h-11 items-center text-p-primary">Відкрити «{item === "topic" ? "Теми" : "Рішення"}»</a></p>
    : <div><button type="button" className={button} disabled={!!busy} onClick={() => onTake(item, i)}>{busy === `${item}:${i}` ? "Переносимо…" : label}</button></div>;
  return <section className="grid min-w-0 grid-cols-1 gap-4 break-words" aria-label="План просування">
    <div><h2 className="text-xl font-bold">План просування</h2><p className="text-[13px] text-p-muted">{when(run.at)} · витрачено {usd(run.spentUsd)} · навичка, версія {run.skill}</p></div>
    {plan.summary && <p>{plan.summary}</p>}
    <Note tone={tone} title={title}>{run.report || text}</Note>
    {run.remarks.length > 0 && <details className={card}><summary className="min-h-11 cursor-pointer content-center font-bold">Зауваження: {run.remarks.length}</summary><ul className="mt-2 grid list-disc gap-1 pl-5 text-sm">{run.remarks.map((r, i) => <li key={i}>{r}</li>)}</ul></details>}
    {empty && <p className={`${card} text-sm`}>Цього разу команда не знайшла пропозицій, які пройшли перевірку. Уточни побажання й спробуй ще раз.</p>}
    {plan.topics.length > 0 && <Group title="Нові теми">{plan.topics.map((t, i) => <article key={i} className={`${card} grid gap-2`}><h4 className="font-bold">{t.title}</h4><p className="text-sm">{t.why}</p>
      <p className="text-sm text-p-muted">Шукають: «{t.query}». Для кого: {t.audience}.</p>{t.source && <Out url={t.source}>Джерело</Out>}{move("topic", i, "Додати в «Теми»")}</article>)}</Group>}
    {plan.videos.length > 0 && <Group title="Краща подача наших відео">{plan.videos.map((v, i) => <article key={v.videoId} className={`${card} grid gap-2`}><h4 className="font-bold">{v.field === "title" ? "Назва" : "Обкладинка"}: «{v.current}»</h4>
      {v.field === "title" ? <ul className="grid list-disc gap-1 pl-5">{v.titles.map(x => <li key={x}>{x}</li>)}</ul> : <p>{v.brief}</p>}<p className="text-sm">{v.why}</p><p className="text-sm text-p-muted">Перевірка через 28 днів: {v.check}</p>{move("video", i, "Додати в «Рішення»")}</article>)}</Group>}
    {plan.posts.length > 0 && <Group title="Де поділитися">{plan.posts.map((p, i) => <article key={i} className={`${card} grid gap-2`}><h4 className="font-bold">{p.place}</h4><p className="text-sm">{p.why}</p><p className="rounded-xl bg-p-bg p-3 whitespace-pre-line">{postText(p)}</p><Copy text={postText(p)} /></article>)}</Group>}
    {!run.sources.length && <p className="text-sm text-p-muted">Пошук в інтернеті цього разу не дав джерел, тому план спирається лише на наші відео.</p>}
    {run.sources.length > 0 && <details className={card}><summary className="min-h-11 cursor-pointer content-center font-bold">Джерела дослідження: {run.sources.length}</summary><ul className="mt-2 grid gap-1">{run.sources.map(s => <li key={s.url}><Out url={s.url}>{s.title || s.url}</Out></li>)}</ul></details>}
  </section>;
}
const postText = (p: { text: string; videoId: string | null }) => p.videoId ? `${p.text}\nhttps://youtu.be/${p.videoId}` : p.text;
const Group = ({ title, children }: { title: string; children: ReactNode }) => <div className="grid min-w-0 grid-cols-1 gap-3"><h3 className="text-lg font-bold">{title}</h3>{children}</div>;
const Out = ({ url, children }: { url: string; children: ReactNode }) => <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 max-w-full items-center text-sm font-bold break-all text-p-primary">{children} ↗</a>;
function Copy({ text }: { text: string }) {
  const [state, setState] = useState<"" | "ok" | "bad">("");
  return <div className="flex flex-wrap items-center gap-3"><button type="button" className={button} onClick={() => void navigator.clipboard.writeText(text).then(() => setState("ok"), () => setState("bad"))}>Скопіювати допис</button><span role="status" className="text-sm">{state === "ok" ? "Скопійовано." : state === "bad" ? "Не вдалося. Виділи текст і скопіюй вручну." : ""}</span></div>;
}
