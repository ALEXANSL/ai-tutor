import type { ImportProblem, Metric } from "@/lib/youtube-growth/contracts";
import { length, number } from "@/lib/youtube-growth/view";

const PROBLEM: Record<ImportProblem["code"], string> = {
  bad_zip: "архів пошкоджений, захищений паролем або має недозволені файли. Завантаж ZIP зі Studio, не змінюючи його",
  not_csv: "це не CSV. Потрібні ZIP або файли CSV зі Studio",
  bad_text: "текст не вдалося прочитати. Можливо, файл відкрили й зберегли в іншій програмі",
  too_many_rows: "забагато рядків, межа 200 тисяч",
  empty: "немає жодного рядка з даними",
  unknown_file: "не схоже на звіт Studio: немає ні стовпця з відео, ні стовпця з датою",
  no_numbers: "немає жодного знайомого показника",
  same_role: "такий самий звіт уже є серед вибраних файлів",
  same_column: "той самий стовпець трапляється двічі",
  long_row: "у рядку більше клітинок, ніж стовпців",
  bad_video: "незрозумілий ідентифікатор відео",
  bad_date: "незрозуміла дата",
  bad_number: "незрозуміле число",
  same_row: "цей рядок уже був",
};
export const problemText = (p: ImportProblem) => `${p.file ? `${p.file}${p.line ? `, рядок ${p.line}` : ""}: ` : ""}${PROBLEM[p.code]}${p.detail ? ` («${p.detail}»)` : ""}.`;

export const ROLE = { table: "відео та підсумок", chart: "дні вибраних відео", days: "дні каналу" };
export const LEVEL: Record<string, string> = { studio_total: "підсумок каналу", studio_videos: "відео", studio_chart: "дні вибраних відео", studio_days: "дні каналу" };

export const STUDIO_METRIC: Partial<Record<Metric, string>> = {
  views: "Перегляди", hoursWatched: "Час перегляду, год", averageViewDuration: "Середня тривалість", averageViewPercentage: "Середня частка", subscribersStudio: "Підписники",
  impressions: "Покази обкладинок", impressionsCtr: "CTR обкладинок",
};
const PERCENT = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function studioValue(metric: Metric, value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return metric === "impressionsCtr" || metric === "averageViewPercentage" ? `${PERCENT.format(value)} %` : metric === "averageViewDuration" ? length(value) : number(value);
}
