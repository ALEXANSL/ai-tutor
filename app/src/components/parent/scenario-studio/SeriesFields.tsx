import { SCENARIO_MAX_EPISODES, SCENARIO_MAX_PREVIOUS, isConsistent, type ScenarioRequest } from "@/lib/scenario-studio";
import { ConsistentCheckbox } from "./ConsistentCheckbox";
import { parentInput } from "@/app/parent/ui";

const label = "block text-sm font-bold";

/** D-169: the brief of a series — the same fields when creating it and when changing it later. */
export function SeriesFields({ value, others = [] }: { value?: ScenarioRequest; others?: { id: string; title: string }[] }) {
  const v = value ?? { kind: "explainer", audience: "kids", episodes: 5, minutes: 3, title: "", idea: "", sourceText: "", notes: "" };
  return <>
    <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="mb-2 text-sm font-bold">Що робимо</legend>
      {([["explainer", "Пізнавальні відео", "Цікаві факти, як усе влаштовано"], ["cartoon", "Мультфільм", "Персонажі й історія, наприклад за книгою"]] as const).map(([kind, title, hint]) =>
        <label key={kind} className="flex min-h-20 cursor-pointer items-start gap-3 rounded-2xl border border-p-line p-4 has-[:checked]:border-p-primary"><input type="radio" name="kind" value={kind} defaultChecked={v.kind === kind} className="mt-1" /><span><strong className="block text-sm">{title}</strong><span className="text-xs text-p-muted">{hint}</span></span></label>)}
    </fieldset>
    <ConsistentCheckbox initial={isConsistent(v)} followKind={!value || value.consistent === undefined} />
    {others.length > 0 && <details open={!!v.continues?.length} className="rounded-2xl border border-p-line p-4">
      <summary className="min-h-8 cursor-pointer text-sm font-bold">{v.continues?.length ? `Продовження: ${v.continues.length === 1 ? "1 попередня серія" : `${v.continues.length} попередні серії`}` : "Це продовження попередньої серії? (новий сезон)"}</summary>
      <p className="mt-2 text-xs text-p-muted">Познач серії, які ця продовжує (до {SCENARIO_MAX_PREVIOUS}). ШІ знатиме, що там уже було, і візьме тих самих персонажів, світ і стиль. Не познач нічого — це нова окрема серія.</p>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">{others.map(o => <li key={o.id}><label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" name="continues" value={o.id} defaultChecked={v.continues?.includes(o.id)} className="size-5" />{o.title}</label></li>)}</ul>
    </details>}
    <label className={label}>Назва серії<input name="title" required maxLength={200} defaultValue={v.title} placeholder="Наприклад, «Динозаврики: велика пригода»" className={`${parentInput} mt-2`} /></label>
    <label className={label}>Про що серія?<textarea name="idea" required maxLength={4000} rows={4} defaultValue={v.idea} placeholder="Тема, головна думка, що глядач має дізнатися або відчути." className={`${parentInput} mt-2 py-3 font-normal`} /></label>
    <label className={label}>Побажання й зауваження (необов’язково)<textarea name="notes" maxLength={4000} rows={4} defaultValue={v.notes ?? ""} placeholder="Наприклад: головний герой — маленький трицератопс Тріо; без страшних сцен; у кожній серії одне просте питання до глядача; закінчувати жартом." className={`${parentInput} mt-2 py-3 font-normal`} /><span className="mt-1 block text-xs font-normal text-p-muted">ШІ обов’язково врахує це і в плані, і в кожному сценарії. Можна доповнювати будь-коли.</span></label>
    <details className="rounded-2xl border border-p-line p-4"><summary className="min-h-8 cursor-pointer text-sm font-bold">Додатково: {v.audience === "adults" ? "для дорослих" : "для дітей"}, {v.episodes} серій по {v.minutes} хв (можна не змінювати)</summary>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className={label}>Для кого<select name="audience" defaultValue={v.audience} className={`${parentInput} mt-2`}><option value="kids">Діти</option><option value="adults">Дорослі</option></select></label>
        <label className={label}>Серій<input name="episodes" type="number" min={1} max={SCENARIO_MAX_EPISODES} defaultValue={v.episodes} className={`${parentInput} mt-2`} /></label>
        <label className={label}>Хвилин на серію<input name="minutes" type="number" min={1} max={12} defaultValue={v.minutes} className={`${parentInput} mt-2`} /></label>
      </div>
    </details>
    <label className={label}>Власний текст (необов’язково)<textarea name="sourceText" maxLength={40000} rows={6} defaultValue={v.sourceText} placeholder="Встав уривок книги чи опис персонажів — ШІ триматиметься твого сюжету й героїв." className={`${parentInput} mt-2 py-3 font-normal`} /></label>
  </>;
}
