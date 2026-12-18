"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { COURSE_MEDIA_MAX, COURSE_MEDIA_MAX_BYTES, courseMediaExtension } from "@/lib/course-media";
import { uploadToSignedUrlWithProgress } from "@/lib/signed-upload";
import { parentInput } from "@/app/parent/ui";
import { courseMediaDraftAction, saveCourseMediaDraftAction } from "@/app/actions/studio";

export interface CourseMediaItem { path: string; caption: string }

/**
 * D-203 (Alex 2026-12-16): «можливість завантажити додаткові скріни». The author adds their own
 * screenshots to a course and writes what each one shows; the presentation team puts every fitting
 * screenshot on its slide, whole and uncropped.
 */
export function CourseMediaUpload({ items, onChange: report, onBusy, english = false, draftOf }: {
  items: CourseMediaItem[]; onChange: (items: CourseMediaItem[]) => void; onBusy?: (busy: boolean) => void; english?: boolean;
  /** D-218: the studio project whose screenshots are saved on every change (and loaded back with thumbnails). */
  draftOf?: string;
}) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<"" | "saving" | "saved" | "error">("");
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(items);
  useEffect(() => { latest.current = items; }, [items]);

  // D-218 (Alex 2026-12-18: «як я їх маю побачити?»): screenshots and captions are stored right away,
  // so they stay after a reload and are visible on any device.
  const pending = useRef<CourseMediaItem[] | null>(null);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useCallback(async () => {
    if (!draftOf || saving.current || !pending.current) return;
    saving.current = true; setSaved("saving");
    try {
      while (pending.current) {
        const next = pending.current; pending.current = null;
        const result = await saveCourseMediaDraftAction(draftOf, next).catch(() => ({ status: "error" as const }));
        setSaved(result.status === "ok" ? "saved" : "error");
      }
    } finally { saving.current = false; }
  }, [draftOf]);
  const onChange = (next: CourseMediaItem[], now = false) => {
    report(next);
    if (!draftOf) return;
    pending.current = next; setSaved("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), now ? 0 : 700);
  };
  useEffect(() => {
    if (!draftOf) return;
    let alive = true;
    courseMediaDraftAction(draftOf).then(result => {
      if (!alive || result.status !== "ok") return;
      setPreviews(current => ({ ...result.previews, ...current }));
      if (result.media.length && !pending.current) { latest.current = result.media; report(result.media); setSaved("saved"); }
    }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per project
  }, [draftOf]);
  useEffect(() => () => { clearTimeout(timer.current); void flush(); }, [flush]);

  async function add(files: FileList | null) {
    const picked = [...files ?? []];
    if (!picked.length) return;
    const room = COURSE_MEDIA_MAX - latest.current.length;
    if (room <= 0) { setStatus(`Можна додати до ${COURSE_MEDIA_MAX} скріншотів на курс.`); return; }
    setBusy(true); onBusy?.(true); setStatus("");
    const problems: string[] = [];
    try {
      for (const [n, file] of picked.slice(0, room).entries()) {
        if (!courseMediaExtension(file.name)) { problems.push(`«${file.name}»: лише PNG, JPG або WEBP.`); continue; }
        if (file.size > COURSE_MEDIA_MAX_BYTES) { problems.push(`«${file.name}»: більше 10 МБ.`); continue; }
        setStatus(`Завантажую ${n + 1} з ${Math.min(picked.length, room)}…`);
        try {
          const response = await fetch("/api/parent/course-media/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileName: file.name, size: file.size }) });
          const init = await response.json().catch(() => ({})) as { token?: string; path?: string };
          if (!response.ok || !init.token || !init.path) throw new Error("init");
          await uploadToSignedUrlWithProgress({ bucket: "course_assets", path: init.path, token: init.token, file });
          const next = [...latest.current, { path: init.path, caption: "" }];
          latest.current = next;
          onChange(next, true);
          setPreviews(current => ({ ...current, [init.path!]: URL.createObjectURL(file) }));
        } catch { problems.push(`«${file.name}»: не вдалося завантажити, спробуй ще раз.`); }
      }
      if (picked.length > room) problems.push(`Додано лише ${room}: більше ${COURSE_MEDIA_MAX} на курс не можна.`);
      setStatus(problems.join(" "));
    } finally {
      setBusy(false); onBusy?.(false);
      if (input.current) input.current.value = "";
    }
  }
  const caption = (index: number, value: string) => onChange(items.map((item, i) => i === index ? { ...item, caption: value } : item));
  const remove = (index: number) => onChange(items.filter((_, i) => i !== index), true);

  return <fieldset className="space-y-3 rounded-2xl border border-p-line p-4">
    <legend className="px-1 text-sm font-bold">Свої скріншоти (необов’язково)</legend>
    <p className="text-xs text-p-muted">Справжні кадри роблять курс конкретнішим: приклад запиту до ШІ, налаштування, підозріле повідомлення, сторінка фейкового магазину. Під кожним коротко напиши, що на ньому{english ? " (можна українською)" : ""}. Команда покаже кожен доречний скріншот на своєму слайді цілим, без обрізання. Особисті дані на скріншотах заздалегідь замаж.</p>
    {items.length > 0 && <ul className="space-y-3">{items.map((item, index) => <li key={item.path} className="flex flex-wrap items-start gap-3 rounded-xl border border-p-line p-3">
      {previews[item.path]
        ? <a href={previews[item.path]} target="_blank" rel="noreferrer" title="Відкрити скріншот повністю" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: preview or a short-lived signed URL */}
          <img src={previews[item.path]} alt={item.caption || `Скріншот ${index + 1}`} className="h-28 w-48 rounded-lg border border-p-line bg-white object-contain" />
        </a>
        : <span className="flex h-28 w-48 items-center justify-center rounded-lg border border-p-line text-xs text-p-muted">Скріншот {index + 1}</span>}
      <label className="min-w-48 flex-1 text-sm font-bold">Що на скріншоті {index + 1}<input aria-label={`Що на скріншоті ${index + 1}`} value={item.caption} maxLength={300} onChange={event => caption(index, event.target.value)} placeholder="Наприклад, «Фейковий магазин: ціна вдвічі нижча, оплата лише на картку»" className={`${parentInput} mt-1 font-normal`} /></label>
      <button type="button" onClick={() => remove(index)} className="min-h-11 text-sm font-bold text-p-primary">Прибрати</button>
    </li>)}</ul>}
    <label className={`inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-p-line bg-p-surface px-4 text-sm font-bold text-p-primary ${busy || items.length >= COURSE_MEDIA_MAX ? "pointer-events-none opacity-50" : ""}`}>
      {busy ? "Завантажую…" : "＋ Додати скріншоти"}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy || items.length >= COURSE_MEDIA_MAX} onChange={event => void add(event.target.files)} className="sr-only" />
    </label>
    {status && <p role="status" className="text-sm text-p-muted">{status}</p>}
    {draftOf && saved && <p aria-live="polite" className="text-xs text-p-muted">{saved === "saving" ? "Зберігаю…" : saved === "saved" ? "Збережено: скріншоти й підписи залишаться після оновлення сторінки." : "Не вдалося зберегти. Перевір інтернет; зміни збережуться з наступною правкою."}</p>}
    <p className="text-xs text-p-muted">Відеофрагменти у слайдах — наступним кроком; поки що додавай кадри з відео як скріншоти.</p>
  </fieldset>;
}
