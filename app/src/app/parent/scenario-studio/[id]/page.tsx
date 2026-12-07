import Link from "next/link";
import { notFound } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { readSeries } from "@/server/scenarios/service";
import { episodeVideoAction, planSeriesAction, writeEpisodeAction } from "@/app/actions/scenarios";
import { PendingButton } from "@/components/parent/PendingButton";
import { CopyButton } from "@/components/parent/scenario-studio/CopyButton";
import { SCENARIO_AUDIENCES, SCENARIO_EPISODE_ESTIMATE_USD, SCENARIO_KINDS, SCENARIO_OUTLINE_ESTIMATE_USD, narrationOnly, pictoryScript } from "@/lib/scenario-studio";
import { PageTitle, parentButton, parentInput } from "../../ui";

export const maxDuration = 300;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ghost = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";

/** D-167: one series — its plan, the script of each episode (copy for Pictory) and the finished videos. */
export default async function SeriesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { familyId } = await requireParentAccess();
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const series = await readSeries(familyId, id);
  if (!series) notFound();
  const r = series.request;
  return <div className="mx-auto max-w-4xl">
    <Link href="/parent/scenario-studio" className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← Майстерня сценаріїв</Link>
    <PageTitle>{r.title}</PageTitle>
    <p className="-mt-2 mb-2 text-sm text-p-muted">{SCENARIO_KINDS[r.kind]} · {SCENARIO_AUDIENCES[r.audience]} · {r.episodes} серій по {r.minutes} хв · витрачено ${series.spentUsd.toFixed(3)}</p>
    <p className="mb-5 max-w-3xl whitespace-pre-wrap text-sm">{r.idea}</p>
    {error && <p role="alert" className="mb-4 rounded-xl border border-p-danger p-4 text-sm">{error}</p>}

    {!series.episodes.length ? <section className="rounded-2xl border border-p-line bg-p-surface p-5">
      <h2 className="text-lg font-bold">Крок 1. План серій</h2>
      <p className="mt-1 text-sm text-p-muted">ШІ придумає назви й зміст {r.episodes} серій і опише вигляд персонажів, щоб у всіх серіях вони були однакові.</p>
      <form action={planSeriesAction.bind(null, id)} className="mt-3"><PendingButton className={parentButton} pending="ШІ складає план… (до хвилини)">Скласти план серій (≈ ${SCENARIO_OUTLINE_ESTIMATE_USD.toFixed(2)})</PendingButton></form>
    </section> : <>
      {series.look && <details className="mb-5 rounded-2xl border border-p-line bg-p-surface p-4 text-sm"><summary className="min-h-8 cursor-pointer font-bold">Вигляд серії (персонажі й стиль, додається до кожної сцени)</summary><p className="mt-2 whitespace-pre-wrap">{series.look}</p>
        <form action={planSeriesAction.bind(null, id)} className="mt-3"><PendingButton className="text-sm font-bold text-p-primary underline" pending="ШІ складає план…">Скласти план наново (≈ ${SCENARIO_OUTLINE_ESTIMATE_USD.toFixed(2)}; сценарії серій зникнуть, посилання на відео лишаться)</PendingButton></form>
      </details>}
      <ol className="space-y-4">{series.episodes.map((episode, index) => <li key={index} id={`e${index + 1}`} className="scroll-mt-4 rounded-2xl border border-p-line bg-p-surface p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="text-p-muted">Серія {index + 1}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-white ${episode.videoUrl ? "bg-p-success" : episode.script ? "bg-p-primary" : "bg-p-muted"}`}>{episode.videoUrl ? "Відео готове" : episode.script ? "Сценарій готовий" : "Без сценарію"}</span>
        </div>
        <h2 className="mt-1 text-lg font-bold">{episode.title}</h2>
        <p className="mt-1 text-sm text-p-muted">{episode.logline}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {episode.script && <CopyButton text={pictoryScript(series, episode, index)} label="📋 Скопіювати для Pictory" className={parentButton} />}
          {episode.script && <CopyButton text={narrationOnly(episode)} label="Лише текст диктора" className={ghost} />}
          <form action={writeEpisodeAction.bind(null, id, index)}><PendingButton className={episode.script ? ghost : parentButton} pending="ШІ пише сценарій… (до хвилини)">{episode.script ? "Написати наново" : "Написати сценарій"} (≈ ${SCENARIO_EPISODE_ESTIMATE_USD.toFixed(2)})</PendingButton></form>
        </div>
        {episode.script && <details className="mt-3 text-sm"><summary className="min-h-8 cursor-pointer font-bold">Сцени ({episode.script.scenes.length})</summary>
          <ol className="mt-2 space-y-3">{episode.script.scenes.map((scene, i) => <li key={i} className="rounded-xl bg-p-bg p-3"><p className="font-bold">{i + 1}. {scene.title}</p><p className="mt-1 whitespace-pre-wrap">{scene.narration}</p><p className="mt-1 text-xs text-p-muted">Картинка: {scene.visualPrompt}</p></li>)}</ol>
        </details>}
        <form action={episodeVideoAction.bind(null, id, index)} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-sm font-bold">Готове відео з Pictory (посилання)<input name="url" type="url" defaultValue={episode.videoUrl ?? ""} placeholder="https://…" className={`${parentInput} mt-1`} /></label>
          <PendingButton className={ghost} pending="Зберігаю…">Зберегти</PendingButton>
          {episode.videoUrl && <a href={episode.videoUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Дивитися ↗</a>}
        </form>
      </li>)}</ol>
    </>}
  </div>;
}
