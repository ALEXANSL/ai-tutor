"use client";

import { parentButton } from "@/app/parent/ui";

/** Without this page any failed button in the parent cabinet showed the browser-like English «This page couldn't load». */
export default function ParentError({ error }: { error: Error & { digest?: string } }) {
  return <section role="alert" className="mx-auto max-w-xl space-y-3 rounded-xl border border-p-line p-5">
    <h1 className="text-lg font-bold">Не вдалося виконати дію</h1>
    <p>Сталася помилка на сервері. Онови сторінку, щоб побачити, чи дія все ж спрацювала, і лише тоді повторюй її.</p>
    <button type="button" className={parentButton} onClick={() => window.location.reload()}>Оновити сторінку</button>
    {error.digest && <p className="text-sm text-p-muted">Код помилки: {error.digest}</p>}
  </section>;
}
