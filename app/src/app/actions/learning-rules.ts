"use server";

import { revalidatePath } from "next/cache";
import { schoolToday } from "@/lib/eschool";
import { cleanRules, RULE_NAMES, type RuleSet } from "@/lib/lesson-hub/rules";
import { requireParentAccess } from "@/server/auth/guards";
import { learningRules, saveLearningRules } from "@/server/lesson-hub/rules";
import type { FormState } from "./state";

/** Child Hub T21: fields are `all:<rule>` and `<subject id>:<rule>` with yes, no or an empty «as for all». */
export async function saveLearningRulesAction(_previous: FormState, form: FormData): Promise<FormState> {
  const { familyId } = await requireParentAccess();
  const sets: Record<string, RuleSet> = {};
  for (const [key, value] of form) {
    const at = key.lastIndexOf(":"), rule = RULE_NAMES.find(name => name === key.slice(at + 1));
    if (at > 0 && rule && (value === "yes" || value === "no")) (sets[key.slice(0, at)] ??= {})[rule] = value === "yes";
  }
  const { all = {}, ...subjects } = sets;
  try {
    await saveLearningRules(familyId, { ...cleanRules({ all, subjects }), offOn: (await learningRules(familyId)).offOn });
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Не вдалося зберегти." }; }
  revalidatePath("/parent/child");
  return { status: "ok", message: "Правила збережено. Вони діють від наступного запиту." };
}

/** One evening without rules, for example before a deadline; tomorrow they are back by themselves. */
export async function pauseLearningRulesAction(form: FormData) {
  const { familyId } = await requireParentAccess();
  await saveLearningRules(familyId, { ...await learningRules(familyId), offOn: form.get("pause") === "on" ? schoolToday() : null });
  revalidatePath("/parent/child");
}
