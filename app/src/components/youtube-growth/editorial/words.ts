import type { ActionStatus, ChangedField, Plan, Result, VariantContent } from "@/lib/youtube-growth/contracts";

export const STATUS: Record<ActionStatus, string> = {
  draft: "Чернетка", in_review: "На перевірці", approved: "Схвалено в застосунку", observed: "Змінено на YouTube", evaluated: "Оцінено", closed: "Завершено", rejected: "Відхилено", deferred: "Відкладено",
};
export const FIELD: Record<ChangedField, string> = { title: "Назва", thumbnail: "Обкладинка" };
export const GOAL: Record<Plan["goal"], string> = { views: "Перегляди", impressionsCtr: "CTR обкладинок", averageViewDuration: "Середня тривалість перегляду" };
export const VERDICT: Record<Result["verdict"], string> = { keep: "Залишити нове", revert: "Повернути попереднє", repeat: "Перевірити ще раз", unclear: "Даних недостатньо" };
export const summaryOf = (c: VariantContent) => c.field === "title" ? c.text : c.brief;
export const isOpen = (s: ActionStatus) => s !== "closed" && s !== "rejected";
