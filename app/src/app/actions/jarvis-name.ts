"use server";

import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { writeName } from "@/server/jarvis/name";
import { displayName, NAME_LIMIT } from "@/lib/jarvis-name";

export async function saveJarvisName(_previous: { ok: boolean; message: string }, form: FormData) {
  const { familyId } = await requireParentAccess();
  const reset = form.get("intent") === "reset";
  const name = reset ? null : displayName(form.get("name"));
  if (!reset && !name) return { ok: false, message: `Почни з літери. До ${NAME_LIMIT} символів, без спеціальних знаків.` };
  try {
    await writeName(familyId, name);
  } catch {
    return { ok: false, message: "Не вдалося зберегти ім’я. Спробуй ще раз." };
  }
  revalidatePath("/parent", "layout");
  return { ok: true, message: reset ? "Стандартне ім’я відновлено." : "Ім’я збережено." };
}
