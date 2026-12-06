"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { voiceActor } from "@/server/voice/service";
import { AUTO_PREP_LIMITS, saveAutoPrepSettings } from "@/server/studio/auto-prep";
import { pairSchoolDevice, unpairSchoolDevice } from "@/server/eschool/autoSync";

function message(error: unknown, fallback: string) { unstable_rethrow(error); return error instanceof Error && error.message.length < 200 && !/secret|supabase|postgres|token/i.test(error.message) ? error.message : fallback; }

/** The parent's monthly limit for schedule preparation ($100/$200/$300). */
export async function setAutoPrepLimitAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try {
    const monthlyUsd = z.number().refine(value => (AUTO_PREP_LIMITS as readonly number[]).includes(value)).parse(raw);
    await saveAutoPrepSettings(familyId, { monthlyUsd });
    revalidatePath("/parent/studio");
    return { status: "ok" as const };
  } catch (error) { return { status: "error" as const, message: message(error, "Не вдалося зберегти ліміт.") }; }
}

/** Alex 2026-12-06: which subjects «Підготовка на тиждень» suggests (pre-ticks). */
export async function setAutoPrepSubjectsAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try {
    const subjectIds = z.array(z.string().uuid()).max(40).parse(raw);
    await saveAutoPrepSettings(familyId, { subjectIds });
    revalidatePath("/parent/studio");
    return { status: "ok" as const };
  } catch (error) { return { status: "error" as const, message: message(error, "Не вдалося зберегти предмети.") }; }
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
