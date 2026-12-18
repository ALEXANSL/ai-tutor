"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { continueCourseModulesAction, courseModulesAction, stopCourseModulesAction } from "@/app/actions/studio";
import type { CourseModules } from "@/server/studio/course-decks";
import { parentButton } from "@/app/parent/ui";
import { CourseMediaUpload, type CourseMediaItem } from "./CourseMediaUpload";
import { CourseVoicePicker } from "./CourseVoicePicker";

/**
 * D-217 (Alex 2026-12-18): the presentation modules of a course can be stopped all at once, given more
 * screenshots and continued. A stopped module is never restarted by the supervisor, only by «Продовжити».
 */
export function CourseModulesControl({ id, english = false }: { id: string; english?: boolean }) {
  const [modules, setModules] = useState<CourseModules | null>(null);
  const [media, setMedia] = useState<CourseMediaItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);

  const apply = useCallback((result: Awaited<ReturnType<typeof courseModulesAction>>) => {
    if (result.status === "ok") { setModules(result.modules); setMedia(result.modules.media); }
    else setMessage(result.message);
  }, []);
  const load = useCallback(async () => apply(await courseModulesAction(id)), [id, apply]);
  useEffect(() => {
    let alive = true;
    courseModulesAction(id).then(result => { if (alive) apply(result); }).catch(() => undefined);
    return () => { alive = false; };
  }, [id, apply]);

  async function act(kind: "stop" | "continue") {
    if (lock.current) return; lock.current = true; setBusy(true); setMessage("");
    try {
      // D-218: screenshots are saved as a draft on every change, so «Продовжити» always hands the current set to the modules.
      const result = kind === "stop" ? await stopCourseModulesAction(id) : await continueCourseModulesAction(id, media);
      if (result.status === "error") setMessage(result.message);
      else { setMessage(kind === "stop" ? "Модулі зупинено. Готові залишились. Додай скріншоти й натисни «Продовжити модулі»." : "Підготовку модулів продовжено."); await load(); }
    } catch { setMessage("Дію не підтверджено. Онови сторінку й спробуй ще раз."); }
    finally { lock.current = false; setBusy(false); }
  }

  if (!modules) return message ? <p role="alert" className="rounded-2xl border border-p-line p-4 text-sm">{message}</p> : null;
  const canStop = modules.working > 0;
  const canContinue = modules.stopped > 0;
  return <section id="modules" aria-label="Модулі курсу" className="scroll-mt-4 space-y-3 rounded-2xl border-2 border-p-primary/40 bg-p-surface p-5 text-sm">
    <h2 className="text-lg font-bold">Модулі курсу</h2>
    <p>Усього {modules.total}: готово {modules.ready}, готуються {modules.working}, зупинено тобою {modules.stopped}{modules.failed ? `, зупинились зі збоєм ${modules.failed}` : ""}.</p>
    {canStop && <div><button type="button" disabled={busy} onClick={() => void act("stop")} className="min-h-11 rounded-xl border border-p-line px-4 font-bold">⏸ Зупинити модулі курсу</button>
      <p className="mt-1 text-xs text-p-muted">Зупиняє всі модулі, які ще готуються. Готові модулі не змінюються. Уже розпочатий виклик ШІ може завершитися й бути оплаченим.</p></div>}
    {canContinue && <>
      <CourseVoicePicker id={id} disabled={busy} />
      <CourseMediaUpload items={media} english={english} draftOf={id} onChange={setMedia} onBusy={value => { setBusy(value); lock.current = value; }} />
      <p className="text-xs text-p-muted">Нові скріншоти отримають модулі, у яких ще не написано сценарій.</p>
      <button type="button" disabled={busy} onClick={() => void act("continue")} className={parentButton}>▶ Продовжити модулі ({modules.stopped})</button>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
