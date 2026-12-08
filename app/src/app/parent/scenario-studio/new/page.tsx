import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { listSeries } from "@/server/scenarios/service";
import { SCENARIO_MAX_PREVIOUS, type ScenarioRequest } from "@/lib/scenario-studio";
import { createSeriesAction } from "@/app/actions/scenarios";
import { PendingButton } from "@/components/parent/PendingButton";
import { SeriesFields } from "@/components/parent/scenario-studio/SeriesFields";
import { PageTitle, parentButton } from "../../ui";

/** D-169: a new series — only the title and the idea are needed, the rest has defaults. Nothing is paid here. */
export default async function NewSeriesPage({ searchParams }: { searchParams: Promise<{ error?: string; after?: string }> }) {
  const { familyId } = await requireParentAccess();
  const { error, after } = await searchParams;
  const all = await listSeries(familyId).catch(() => []);
  // «Новий сезон»: start from the earlier series — same kind, audience, length and style; it and its own seasons are marked as continued.
  const previous = all.find(row => row.id === after)?.series;
  const value: ScenarioRequest | undefined = previous && after ? {
    ...previous.request, title: `${previous.request.title} — сезон ${2 + (previous.request.continues?.length ?? 0)}`, idea: "", sourceText: "", notes: previous.request.notes ?? "",
    continues: [after, ...(previous.request.continues ?? [])].slice(0, SCENARIO_MAX_PREVIOUS),
  } : undefined;
  return <div className="mx-auto max-w-3xl">
    <Link href="/parent/scenario-studio" className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← Майстерня сценаріїв</Link>
    <PageTitle>{previous ? "Новий сезон (продовження)" : "Нова серія"}</PageTitle>
    <form action={createSeriesAction} className="space-y-5">
      <SeriesFields value={value} others={all.map(row => ({ id: row.id, title: row.series.request.title }))} />
      <p className="text-sm text-p-muted">Збереження нічого не коштує. ШІ запускається лише кнопками на сторінці серії: план ≈ $0,03, сценарій однієї серії з перевіркою ≈ $0,08 (з бюджету ШІ сім’ї).</p>
      <PendingButton className={parentButton} pending="Зберігаю…" hint={null}>Зберегти серію</PendingButton>
      {error && <p role="alert" className="rounded-xl border border-p-danger p-4 text-sm">{error}</p>}
    </form>
  </div>;
}
