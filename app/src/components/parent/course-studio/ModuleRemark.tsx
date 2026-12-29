import { parentButton, parentInput } from "@/app/parent/ui";

/** D-264: a remark to a course module the team is still working on. */
export function ModuleRemark({ action, notes }: { action: (form: FormData) => Promise<void>; notes?: string }) {
  return <details className="mt-1 text-sm">
    <summary className="inline-flex min-h-11 cursor-pointer items-center font-bold">✏️ Додати зауваження</summary>
    {notes && <p className="whitespace-pre-wrap break-words text-p-muted">Уже передано: {notes}</p>}
    <form action={action} className="mt-2 space-y-2">
      <label className="block font-bold">Що врахувати команді?
        <textarea name="remarks" required minLength={5} maxLength={3000} rows={3} className={`${parentInput} mt-1 w-full py-2 font-normal`} placeholder="Наприклад: показати готовий сайт на першому слайді; більше прикладів для майстра з ремонту." />
      </label>
      <p className="text-xs text-p-muted">Перевірені факти й дослідження збережуться, а сценарій команда напише знову вже з твоїм зауваженням. Що ближче модуль до готовності, то дорожче: до вартості нового модуля.</p>
      <button className={parentButton}>Передати команді</button>
    </form>
  </details>;
}
