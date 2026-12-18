"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { courseYouTubeAction, queueCourseYouTubeAction } from "@/app/actions/studio";
import { parentButton } from "@/app/parent/ui";

type State = Extract<Awaited<ReturnType<typeof courseYouTubeAction>>, { status: "ok" }>["youtube"];

/**
 * D-228 (Alex 2026-12-18): an adult course goes to the adult courses channel, never the children's one.
 * One button puts the whole course in line; modules go up one by one in course order, each with our own
 * subtitles, chapters and the requests from its slides in the description.
 */
export function CourseYouTubeControl({ id }: { id: string }) {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const load = useCallback(async () => {
    const result = await courseYouTubeAction(id);
    if (result.status === "ok") setState(result.youtube); else setMessage(result.message);
  }, [id]);
  useEffect(() => {
    let alive = true;
    courseYouTubeAction(id).then(result => { if (alive && result.status === "ok") setState(result.youtube); }).catch(() => undefined);
    return () => { alive = false; };
  }, [id]);

  async function queue() {
    if (lock.current) return; lock.current = true; setBusy(true); setMessage("");
    try {
      const result = await queueCourseYouTubeAction(id);
      if (result.status === "error") setMessage(result.message);
      else { setMessage(result.waiting ? `У черзі ${result.waiting} модулів. Вони підуть на канал по черзі, у порядку курсу, щойно готове відео кожного.` : "Усі модулі вже на каналі."); await load(); }
    } catch { setMessage("Дію не підтверджено. Онови сторінку й спробуй ще раз."); }
    finally { lock.current = false; setBusy(false); }
  }

  if (!state) return null;
  return <section aria-label="Курс на YouTube" className="space-y-3 rounded-2xl border border-p-line bg-p-surface p-5 text-sm">
    <h2 className="text-lg font-bold">Курс на YouTube</h2>
    {!state.connected ? <>
      <p>Модулі для дорослих ідуть лише на окремий канал дорослих курсів, не на дитячий. Підключи його один раз у Майстерні YouTube.</p>
      <a href="/parent/youtube#adult-channel" className={`${parentButton} inline-flex items-center`}>Підключити канал курсів</a>
    </> : <>
      <p>Канал: {state.handle ? <a className="underline" href={`https://www.youtube.com/${state.handle}`} target="_blank" rel="noreferrer">{state.channel}</a> : state.channel}.
        {state.waiting ? ` У черзі на канал: ${state.waiting}.` : ""}
        {state.playlistId ? <> <a className="underline" href={`https://www.youtube.com/playlist?list=${state.playlistId}`} target="_blank" rel="noreferrer">Плейлист курсу ↗</a></> : null}</p>
      <p className="text-xs text-p-muted">Кожен модуль іде зі своїми субтитрами (точний текст озвучки), розділами за слайдами й запитами з відео в описі. Модулі йдуть по черзі в порядку курсу; ті, що ще готуються, підуть, щойно буде готове їхнє відео.</p>
      <button type="button" disabled={busy} onClick={() => void queue()} className={parentButton}>▶ Викласти курс на YouTube</button>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
