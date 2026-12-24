"use client";
import { useEffect, useState } from "react";
import type { Kind, Period, Retention as Data, Timeline } from "@/lib/youtube-growth/contracts";
import { length } from "@/lib/youtube-growth/view";
import { ask, type Answer } from "../api";
import { Note, button, card } from "../ui";
import { Curve, pointsOf } from "./Curve";

const WHY: Record<Extract<Timeline, { state: "none" }>["why"], string> = {
  off: "Прив’язку до слайдів зараз вимкнено.",
  not_ours: "Це відео викладав не застосунок, тому його слайди невідомі.",
  no_slides: "Це відео зроблено не зі слайдів уроку.",
  replaced: "Урок відтоді змінили, тому слайди відео на YouTube вже невідомі.",
  unknown_length: "YouTube не повідомив тривалості відео, тому слайди не прив’язано.",
  unreadable: "У файлі відео не вдалося точно знайти межі слайдів.",
  other_length: "Тривалість відео на YouTube інша, ніж у нашого файлу, тому слайди не прив’язано.",
  failed: "Наш файл відео зараз не прочитався. Онови сторінку трохи пізніше.",
};

export function Retention({ kind, videoId, period }: { kind: Kind; videoId: string; period: Period }) {
  const { from, to } = period, [attempt, setAttempt] = useState(0), [answer, setAnswer] = useState<Answer<Data> | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    ask<Data>(`${kind}/videos/${videoId}/retention?${new URLSearchParams({ from, to })}`, { signal: stop.signal }).then(setAnswer, () => undefined);
    return () => stop.abort();
  }, [kind, videoId, from, to, attempt]);
  const failure = answer && (answer.ok ? answer.data.curve.state === "failed" ? answer.data.curve.error.message : null : answer.message);
  return <section className={`${card} grid grid-cols-1 gap-3`} aria-busy={!answer}>
    <h3 className="text-lg font-bold">Де зупиняють перегляд</h3>
    {!answer ? <p role="status" className="text-sm text-p-muted">Читаємо криву з Google…</p>
      : failure ? <Note tone="bad" title="Кривої зараз немає" action={<button type="button" className={button} onClick={() => { setAnswer(null); setAttempt(attempt + 1); }}>Спробувати ще раз</button>}>{failure}</Note>
        : answer.ok && <Shown data={answer.data} />}
  </section>;
}

function Shown({ data }: { data: Data }) {
  const points = data.curve.state === "ok" ? pointsOf(data.curve) : [], timeline = data.timeline.state === "ok" ? data.timeline : null;
  if (!points.some(p => p.value !== null)) return <p className="text-sm">За цей період Google не дав кривої. Найчастіше переглядів ще замало. Спробуй довший період. Середня тривалість криву не замінює.</p>;
  if (data.durationSeconds === null) return <p className="text-sm">YouTube не повідомив тривалості відео, а без неї криву не розкласти за часом. Онови сторінку трохи пізніше.</p>;
  const gap = points.length > 1 ? (points[1]!.ratio - points[0]!.ratio) * data.durationSeconds : null;
  return <>
    <p className="text-sm text-p-muted">100% означає, що це місце дивилися стільки ж разів, скільки запускали відео. Більше буває, коли місце переглядають повторно.{gap !== null && gap >= 1 ? ` Одна точка охоплює приблизно ${length(gap)}, тож межі приблизні.` : ""}</p>
    <Curve points={points} seconds={data.durationSeconds} timeline={timeline} videoId={data.videoId} />
    {data.timeline.state === "none" && <p className="text-sm">{WHY[data.timeline.why]} Сама крива від цього не залежить.</p>}
    <Note title="Крива показує де, але не чому">Спад буває через складне пояснення, перемотування або випадкових глядачів. Подивися сцену до спаду й після нього, а здогад запиши окремо в «Рішеннях».</Note>
  </>;
}
