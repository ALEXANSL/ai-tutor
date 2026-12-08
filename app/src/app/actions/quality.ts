"use server";

import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { saveQualitySettings } from "@/server/quality/rules";

/** D-175: Alex's own rules for every agent and the quality switches (settings page). */
export async function saveQualitySettingsAction(form: FormData) {
  const { familyId } = await requireParentAccess();
  await saveQualitySettings(familyId, {
    research: form.get("research") === "on",
    recheck: form.get("recheck") === "on",
    rules: String(form.get("rules") ?? ""),
  });
  revalidatePath("/parent/settings");
}
