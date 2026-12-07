import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { createSeriesAction } from "@/app/actions/scenarios";
import { PendingButton } from "@/components/parent/PendingButton";
import { SCENARIO_MAX_EPISODES } from "@/lib/scenario-studio";
import { PageTitle, parentButton, parentInput } from "../../ui";

/** D-169: a new series — only the title and the idea are needed, the rest has defaults. Nothing is paid here. */
export default async function NewSeriesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireParentAccess();
  const { error } = await searchParams;
  const label = "block text-sm font-bold";
  return <div className="mx-auto max-w-3xl">
    <Link href="/parent/scenario-studio" className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← Майстерня сценаріїв</Link>
    <PageTitle>Нова серія</PageTitle>
    <form action={createSeriesAction} className="space-y-5">
      <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="mb-2 text-sm font-bold">Що робимо</legend>
        {([["explainer", "Пізнавальні відео", "Цікаві факти, як усе влаштовано"], ["cartoon", "Мультфільм", "Персонажі й історія, наприклад за книгою"]] as const).map(([value, title, hint], i) =>
          <label key={value} className="flex min-h-20 cursor-pointer items-start gap-3 rounded-2xl border border-p-line p-4 has-[:checked]:border-p-primary"><input type="radio" name="kind" value={value} defaultChecked={i === 0} className="mt-1" /><span><strong className="block text-sm">{title}</strong><span className="text-xs text-p-muted">{hint}</span></span></label>)}
      </fieldset>
      <label className={label}>Назва серії<input name="title" required maxLength={200} placeholder="Наприклад, «Динозаврики: велика пригода»" className={`${parentInput} mt-2`} /></label>
      <label className={label}>Про що серія?<textarea name="idea" required maxLength={4000} rows={4} placeholder="Тема, головна думка, що глядач має дізнатися або відчути." className={`${parentInput} mt-2 py-3 font-normal`} /></label>
      <details className="rounded-2xl border border-p-line p-4"><summary className="min-h-8 cursor-pointer text-sm font-bold">Додатково: для дітей, 5 серій по 3 хв (можна не змінювати)</summary>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className={label}>Для кого<select name="audience" defaultValue="kids" className={`${parentInput} mt-2`}><option value="kids">Діти</option><option value="adults">Дорослі</option></select></label>
          <label className={label}>Серій<input name="episodes" type="number" min={1} max={SCENARIO_MAX_EPISODES} defaultValue={5} className={`${parentInput} mt-2`} /></label>
          <label className={label}>Хвилин на серію<input name="minutes" type="number" min={1} max={12} defaultValue={3} className={`${parentInput} mt-2`} /></label>
        </div>
      </details>
      <label className={label}>Власний текст (необов’язково)<textarea name="sourceText" maxLength={40000} rows={6} placeholder="Встав уривок книги чи опис персонажів — ШІ триматиметься твого сюжету й героїв." className={`${parentInput} mt-2 py-3 font-normal`} /></label>
      <p className="text-sm text-p-muted">Збереження нічого не коштує. ШІ запускається лише кнопками на сторінці серії: план ≈ $0,01, сценарій однієї серії ≈ $0,02 (з бюджету ШІ сім’ї).</p>
      <PendingButton className={parentButton} pending="Зберігаю…">Зберегти серію</PendingButton>
      {error && <p role="alert" className="rounded-xl border border-p-danger p-4 text-sm">{error}</p>}
    </form>
  </div>;
}
