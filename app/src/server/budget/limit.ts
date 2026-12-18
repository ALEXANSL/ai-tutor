import "server-only";
import { forFamily, getFamilyTimezone } from "../db/family-scope";
import { familyDateParts, monthKey } from "./time";

/** D-206: the parent's own monthly AI limit, changed from «Бюджет і моделі». */
export const MIN_MONTHLY_LIMIT_USD = 10;
export const MAX_MONTHLY_LIMIT_USD = 2000;

/** Same thresholds as app_private.budget_state_for (ADR-012). */
export function budgetStateFor(spentUsd: number, limitUsd: number) {
  if (!(limitUsd > 0)) return "normal" as const;
  if (spentUsd >= limitUsd * 1.1) return "hard_stop" as const;
  if (spentUsd >= limitUsd) return "budget" as const;
  if (spentUsd >= limitUsd * 0.8) return "warned" as const;
  return "normal" as const;
}

export function parseMonthlyLimit(raw: unknown): number | null {
  const text = String(raw ?? "").replace(",", ".").replace(/[$\s]/g, "");
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < MIN_MONTHLY_LIMIT_USD || value > MAX_MONTHLY_LIMIT_USD) return null;
  return Math.round(value * 100) / 100;
}

/**
 * Saves the limit. AI calls read it live (get_budget_state), so paused work can continue at once;
 * this month's stored row is updated too so the dashboard shows the new limit and state right away.
 */
export async function setMonthlyLimit(familyId: string, limitUsd: number) {
  const scope = forFamily(familyId);
  const saved = await scope.update("parent_settings", { monthly_limit_usd: limitUsd });
  if (saved.error) throw new Error("Не вдалося зберегти ліміт. Спробуй ще раз.");
  const month = monthKey(familyDateParts(new Date(), await getFamilyTimezone(scope)));
  const { data } = await scope.select("spend_months", "spent_usd, state").eq("month", month).maybeSingle<{ spent_usd: number | string; state: string }>();
  if (!data) return { spentUsd: 0, state: "normal" as const };
  const spentUsd = Number(data.spent_usd);
  const state = budgetStateFor(spentUsd, limitUsd);
  await scope.update("spend_months", { limit_usd: limitUsd, state, ...(state !== data.state ? { state_changed_at: new Date().toISOString() } : {}) }).eq("month", month);
  return { spentUsd, state };
}

/** D-221: the limit and this month's spend for the «Налаштування» page. */
export async function loadMonthlyLimit(familyId: string) {
  const scope = forFamily(familyId);
  const month = monthKey(familyDateParts(new Date(), await getFamilyTimezone(scope)));
  const [settings, spend] = await Promise.all([
    scope.select("parent_settings", "monthly_limit_usd").maybeSingle<{ monthly_limit_usd: number | string | null }>(),
    scope.select("spend_months", "spent_usd").eq("month", month).maybeSingle<{ spent_usd: number | string }>(),
  ]);
  const limitUsd = Number(settings.data?.monthly_limit_usd ?? 100);
  const spentUsd = Number(spend.data?.spent_usd ?? 0);
  return { limitUsd, spentUsd, state: budgetStateFor(spentUsd, limitUsd) };
}
