"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { cardPrepInfoAction, prepareCardLessonAction, type CardPrepInfo } from "@/app/actions/school-prep";

/** «Підготувати урок» right on a diary card (parent): topic and homework come from the diary, the
 * textbook and the lesson already in the base are found by themselves. Two choices and an optional
 * wish; one button launches it. Nothing is spent before that button. */
export function SchoolCardPrep({ lessonId, topic }: { lessonId: string; topic: string }) {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<CardPrepInfo | null>(null);
  const [extended, setExtended] = useState(false);
  const [wish, setWish] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const choice = (on: boolean) => `flex min-h-14 flex-1 cursor-pointer items-center gap-2 rounded-xl border-2 px-3 text-sm font-bold ${on ? "border-p-primary bg-[color-mix(in_srgb,var(--p-primary)_10%,transparent)]" : "border-p-line"}`;

  const expand = () => start(async () => {
    setOpen(true);
    if (!info) setInfo(await cardPrepInfoAction(lessonId).catch(() => ({ status: "error" as const, message: "Не вдалося перевірити матеріали. Спробуй ще раз." })));
  });
  const launch = () => start(async () => {
    setError("");
    const id = requestId ?? crypto.randomUUID(); setRequestId(id);
    const result = await prepareCardLessonAction({ lessonId, wish, extended, requestId: id }).catch(() => ({ status: "error" as const, message: "Не вдалося запустити. Спробуй ще раз." }));
    if (result.status === "error") setError(result.message); else setDone(result.href);
  });

  if (done) return <div role="status" className="space-y-2 rounded-2xl border-2 border-p-primary bg-p-surface p-4">
    <p className="font-bold">Урок готується сам. Можна закрити сторінку.</p>
    <p className="text-sm">Коли він буде готовий, перегляньте його й опублікуйте дитині.</p>
    <Link href={done} className="inline-flex min-h-11 items-center font-bold text-p-primary">Відкрити підготовку →</Link>
  </div>;
  if (!open) return <button type="button" onClick={expand} className="flex min-h-12 w-full items-center justify-center rounded-2xl bg-p-primary px-4 font-bold text-white">✨ Підготувати урок до цієї теми</button>;
  return <section aria-label="Підготувати урок" className="space-y-3 rounded-2xl border-2 border-p-primary bg-p-surface p-4">
    <h3 className="text-lg font-bold">Підготувати урок{topic ? `: ${topic}` : ""}</h3>
    {!info ? <p role="status" className="text-sm">Шукаю підручник і готові уроки…</p> : info.status === "error" ? <p role="alert" className="text-sm font-bold">{info.message}</p> : <>
      <ul className="space-y-1 text-sm">
        <li>{info.book ? `📘 Основа: ${info.book}` : "📘 Підручника предмета в бібліотеці немає: урок спиратиметься на тему зі щоденника."}</li>
        {info.homework > 0 && <li>📝 Окремо розберемо домашнє завдання (без готових відповідей).</li>}
        {info.existing && <li>📚 У базі вже є урок: {info.existing.href ? <Link href={info.existing.href} className="font-bold text-p-primary">{info.existing.title}</Link> : info.existing.title}</li>}
      </ul>
      <fieldset className="flex flex-wrap gap-2"><legend className="mb-1 text-sm font-bold">Який урок</legend>
        <label className={choice(!extended)}><input type="radio" className="h-5 w-5" name={`kind-${lessonId}`} checked={!extended} onChange={() => setExtended(false)} />{info.existing ? "Новий урок" : "Звичайний урок"}<span className="font-normal text-p-muted">20–30 хв</span></label>
        <label className={choice(extended)}><input type="radio" className="h-5 w-5" name={`kind-${lessonId}`} checked={extended} onChange={() => setExtended(true)} />Розширений урок<span className="font-normal text-p-muted">{info.existing ? "на основі наявного" : "глибше й більше практики"}</span></label>
      </fieldset>
      <label className="block text-sm font-bold">Побажання (необов’язково)
        <textarea value={wish} maxLength={2000} rows={2} onChange={event => setWish(event.target.value)} placeholder="Напр.: поясни через приклади з життя, більше картинок" className="mt-1 w-full rounded-xl border border-p-line bg-p-bg p-3 font-normal" />
      </label>
      <p className="text-xs text-p-muted">Буде озвучена презентація з ілюстраціями. Орієнтовно $3–5 з бюджету ШІ сім’ї.</p>
      {error && <p role="alert" className="text-sm font-bold">{error}</p>}
      <button type="button" disabled={pending} onClick={launch} className="flex min-h-12 w-full items-center justify-center rounded-2xl bg-p-primary px-4 font-bold text-white disabled:opacity-60">{pending ? "Запускаю…" : "Підготувати урок"}</button>
    </>}
  </section>;
}
