"use server";

import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { MAX_MONTHLY_LIMIT_USD, MIN_MONTHLY_LIMIT_USD, parseMonthlyLimit, setMonthlyLimit } from "@/server/budget/limit";
import type { FormState } from "./state";

/** D-206: parent changes the monthly AI limit; paused Майстерня work can then be restarted. */
export async function saveMonthlyLimitAction(_prev: FormState, form: FormData): Promise<FormState> {
  const { familyId } = await requireParentAccess();
  const limit = parseMonthlyLimit(form.get("limitUsd"));
  if (limit === null) return { status: "error", message: `Введи суму від $${MIN_MONTHLY_LIMIT_USD} до $${MAX_MONTHLY_LIMIT_USD}.` };
  try {
    const { spentUsd, state } = await setMonthlyLimit(familyId, limit);
    revalidatePath("/parent/budget");
    revalidatePath("/parent/settings");
    if (state === "budget" || state === "hard_stop") return { status: "ok", message: `Ліміт $${limit} збережено, але витрати цього місяця ($${spentUsd.toFixed(2)}) уже його досягли. Щоб продовжити, постав більше.` };
    return { status: "ok", message: `Ліміт $${limit} збережено. До кінця місяця доступно ще $${Math.max(0, limit - spentUsd).toFixed(2)}. Зупинені уроки тепер можна перезапустити: Майстерня → «Потрібна твоя увага» → «↻ Перезапустити».` };
  } catch (e) { return { status: "error", message: (e as Error).message }; }
}
