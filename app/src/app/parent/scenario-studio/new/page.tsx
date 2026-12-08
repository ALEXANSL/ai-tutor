import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { createSeriesAction } from "@/app/actions/scenarios";
import { PendingButton } from "@/components/parent/PendingButton";
import { SeriesFields } from "@/components/parent/scenario-studio/SeriesFields";
import { PageTitle, parentButton } from "../../ui";

/** D-169: a new series — only the title and the idea are needed, the rest has defaults. Nothing is paid here. */
export default async function NewSeriesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireParentAccess();
  const { error } = await searchParams;
  return <div className="mx-auto max-w-3xl">
    <Link href="/parent/scenario-studio" className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← Майстерня сценаріїв</Link>
    <PageTitle>Нова серія</PageTitle>
    <form action={createSeriesAction} className="space-y-5">
      <SeriesFields />
      <p className="text-sm text-p-muted">Збереження нічого не коштує. ШІ запускається лише кнопками на сторінці серії: план ≈ $0,01, сценарій однієї серії ≈ $0,02 (з бюджету ШІ сім’ї).</p>
      <PendingButton className={parentButton} pending="Зберігаю…" hint={null}>Зберегти серію</PendingButton>
      {error && <p role="alert" className="rounded-xl border border-p-danger p-4 text-sm">{error}</p>}
    </form>
  </div>;
}
