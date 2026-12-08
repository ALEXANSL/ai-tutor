import { SCENARIO_AGES, SCENARIO_FORMATS, SCENARIO_MAX_EPISODES, SCENARIO_MAX_PREVIOUS, ageOf, formatOf, isConsistent, type ScenarioRequest } from "@/lib/scenario-studio";
import { ConsistentCheckbox } from "./ConsistentCheckbox";
import { parentInput } from "@/app/parent/ui";

const label = "block text-sm font-bold";

/** D-169: the brief of a series — the same fields when creating it and when changing it later. */
export function SeriesFields({ value, others = [] }: { value?: ScenarioRequest; others?: { id: string; title: string }[] }) {
  const v: ScenarioRequest = value ?? { kind: "explainer", audience: "kids", format: "documentary", age: "10-14", episodes: 5, minutes: 5, minutesMax: 7, title: "", idea: "", sourceText: "", notes: "" };
  const format = formatOf(v);
  return <>
    {/* Alex 2026-12-08: cartoons and realistic videos are different categories; the format and the viewers' age are explicit. */}
    <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 text-sm font-bold">Формат</legend>
      {(Object.keys(SCENARIO_FORMATS) as (keyof typeof SCENARIO_FORMATS)[]).map(key =>
        <label key={key} className="flex min-h-20 cursor-pointer items-start gap-3 rounded-2xl border border-p-line p-4 has-[:checked]:border-p-primary"><input type="radio" name="format" value={key} defaultChecked={format === key} className="mt-1" /><span><strong className="block text-sm">{SCENARIO_FORMATS[key].title}</strong><span className="text-xs text-p-muted">{SCENARIO_FORMATS[key].hint}</span></span></label>)}
    </fieldset>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className={label}>Для кого<select name="age" defaultValue={ageOf(v)} className={`${parentInput} mt-2`}>{(Object.keys(SCENARIO_AGES) as (keyof typeof SCENARIO_AGES)[]).map(key => <option key={key} value={key}>{SCENARIO_AGES[key]}</option>)}</select></label>
      <label className={label}>Тривалість серії, від (хв)<input name="minutes" type="number" min={1} max={12} defaultValue={v.minutes} className={`${parentInput} mt-2`} /></label>
      <label className={label}>до (хв)<input name="minutesMax" type="number" min={1} max={15} defaultValue={v.minutesMax ?? v.minutes} className={`${parentInput} mt-2`} /></label>
    </div>
    <ConsistentCheckbox initial={isConsistent(v)} followKind={!value || value.consistent === undefined} />
    {others.length > 0 && <details open={!!v.continues?.length} className="rounded-2xl border border-p-line p-4">
      <summary className="min-h-8 cursor-pointer text-sm font-bold">{v.continues?.length ? `Продовження: ${v.continues.length === 1 ? "1 попередня серія" : `${v.continues.length} попередні серії`}` : "Це продовження попередньої серії? (новий сезон)"}</summary>
      <p className="mt-2 text-xs text-p-muted">Познач серії, які ця продовжує (до {SCENARIO_MAX_PREVIOUS}). ШІ знатиме, що там уже було, і візьме тих самих персонажів, світ і стиль. Не познач нічого — це нова окрема серія.</p>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">{others.map(o => <li key={o.id}><label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" name="continues" value={o.id} defaultChecked={v.continues?.includes(o.id)} className="size-5" />{o.title}</label></li>)}</ul>
    </details>}
    <label className={label}>Назва серії<input name="title" required maxLength={200} defaultValue={v.title} placeholder="Наприклад, «Динозаврики: велика пригода»" className={`${parentInput} mt-2`} /></label>
    <label className={label}>Про що серія?<textarea name="idea" required maxLength={4000} rows={4} defaultValue={v.idea} placeholder="Тема, головна думка, що глядач має дізнатися або відчути." className={`${parentInput} mt-2 py-3 font-normal`} /></label>
    <label className={label}>Побажання й зауваження (необов’язково)<textarea name="notes" maxLength={4000} rows={4} defaultValue={v.notes ?? ""} placeholder="Наприклад: реалістичне відео якості документального фільму; лише реальні місця й перевірені факти; у кожній серії одне питання до глядача." className={`${parentInput} mt-2 py-3 font-normal`} /><span className="mt-1 block text-xs font-normal text-p-muted">Це головні вимоги: ШІ ставить їх вище за все інше, а окрема перевірка звіряє з ними кожен сценарій. Можна доповнювати будь-коли.</span></label>
    <label className={`${label} max-w-40`}>Скільки серій<input name="episodes" type="number" min={1} max={SCENARIO_MAX_EPISODES} defaultValue={v.episodes} className={`${parentInput} mt-2`} /></label>
    <label className={label}>Власний текст (необов’язково)<textarea name="sourceText" maxLength={40000} rows={6} defaultValue={v.sourceText} placeholder="Встав уривок книги чи опис персонажів — ШІ триматиметься твого сюжету й героїв." className={`${parentInput} mt-2 py-3 font-normal`} /></label>
  </>;
}
