import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { listSeries } from "@/server/scenarios/service";
import { SCENARIO_AGES, SCENARIO_FORMATS, ageOf, formatOf } from "@/lib/scenario-studio";
import { PageTitle } from "../ui";

/**
 * D-169 «Майстерня сценаріїв»: series of educational videos and cartoons for Pictory.
 * Scripts for ready lessons stay in the Відеотека («Відео за уроками»), linked here, not duplicated.
 */
export default async function ScenarioStudioPage() {
  const { familyId } = await requireParentAccess();
  const all = await listSeries(familyId).catch(() => null);
  return <div className="mx-auto max-w-6xl">
    <PageTitle>Майстерня сценаріїв</PageTitle>
    <div className="-mt-2 mb-4"><Link href="/parent/scenario-studio/new" className="inline-flex min-h-12 items-center rounded-xl bg-p-primary px-5 text-[15px] font-bold text-white">✨ Нова серія</Link></div>
    <p className="mb-6 max-w-3xl text-sm leading-relaxed text-p-muted">Серія пізнавальних відео чи мультфільм: ШІ складе план серій і напише сценарій кожної — сцени з дослівним текстом диктора й описом картинки без написів. Скопіюй сценарій у Pictory («Script to video»), а готове відео додай сюди посиланням. Сценарій до готового уроку — у <Link href="/parent/videos" className="font-bold text-p-primary">Відеотеці, «Відео за уроками»</Link>.</p>
    {all === null ? <p role="alert" className="rounded-xl border border-p-line p-4 text-sm">Не вдалося завантажити серії. Онови сторінку.</p>
      : !all.length ? <section className="rounded-2xl border border-dashed border-p-line bg-p-surface p-7"><h2 className="text-xl font-bold">Тут з’являться твої серії</h2><p className="mt-2 max-w-2xl text-sm text-p-muted">Наприклад: мультфільм за книгою про динозаврів на 6 серій по 3 хвилини, або пізнавальна серія «Як влаштований вулкан».</p></section>
      : <ul className="grid gap-4 md:grid-cols-2">{all.map(({ id, series }) => {
        const scripts = series.episodes.filter(e => e.script).length, videos = series.episodes.filter(e => e.videoUrl).length;
        return <li key={id} className="flex flex-col gap-2 rounded-2xl border border-p-line bg-p-surface p-5">
          <span className="text-xs font-bold text-p-muted">{SCENARIO_FORMATS[formatOf(series.request)].title} · {SCENARIO_AGES[ageOf(series.request)]}</span>
          <h2 className="break-words text-lg font-bold">{series.request.title}</h2>
          <p className="text-sm">{series.episodes.length ? `Серій: ${series.episodes.length} · сценаріїв: ${scripts} · готових відео: ${videos}` : "План серій ще не складено"}</p>
          <Link href={`/parent/scenario-studio/${id}`} className="mt-auto inline-flex min-h-11 items-center self-start font-bold text-p-primary">Відкрити →</Link>
        </li>;
      })}</ul>}
  </div>;
}
