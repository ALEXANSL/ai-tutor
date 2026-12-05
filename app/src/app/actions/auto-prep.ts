"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { voiceActor } from "@/server/voice/service";
import { AUTO_PREP_LIMITS, planAutoPrep, saveAutoPrepSettings } from "@/server/studio/auto-prep";
import { pairSchoolDevice, unpairSchoolDevice } from "@/server/eschool/autoSync";

function message(error: unknown, fallback: string) { unstable_rethrow(error); return error instanceof Error && error.message.length < 200 && !/secret|supabase|postgres|token/i.test(error.message) ? error.message : fallback; }

/** D-157: the parent's monthly limit for automatic preparation (0 = off). Setting it also
 * runs the first planning at once, so the parent sees started topics without waiting a night. */
export async function setAutoPrepLimitAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try {
    const monthlyUsd = z.number().refine(value => (AUTO_PREP_LIMITS as readonly number[]).includes(value)).parse(raw);
    await saveAutoPrepSettings(familyId, monthlyUsd);
    let launched = 0;
    if (monthlyUsd) { const { child } = await voiceActor(familyId); const run = await planAutoPrep(familyId, child.id); if (run.status === "ok") launched = run.launched.length; }
    revalidatePath("/parent/studio");
    return { status: "ok" as const, launched };
  } catch (error) { return { status: "error" as const, message: message(error, "Не вдалося зберегти ліміт.") }; }
}

/** D-157: a device token for the Chrome helper's daily diary sync (never the diary password). */
export async function pairSchoolDeviceAction() {
  const { familyId } = await requireParentAccess();
  try { const { child } = await voiceActor(familyId); const token = await pairSchoolDevice(familyId, child.id); return { status: "ok" as const, token }; }
  catch (error) { return { status: "error" as const, message: message(error, "Не вдалося увімкнути автосинхронізацію.") }; }
}
export async function unpairSchoolDeviceAction() {
  const { familyId } = await requireParentAccess();
  try { const { child } = await voiceActor(familyId); await unpairSchoolDevice(familyId, child.id); revalidatePath("/parent/school"); return { status: "ok" as const }; }
  catch (error) { return { status: "error" as const, message: message(error, "Не вдалося вимкнути автосинхронізацію.") }; }
}
