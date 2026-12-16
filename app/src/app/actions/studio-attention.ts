"use server";
import { z } from "zod";
import { unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { discardAttentionItem, restartAttentionItem, type AttentionResult } from "@/server/studio/attention";

const input = z.object({ kind: z.enum(["lesson", "presentation"]), id: z.string().uuid(), action: z.enum(["restart", "discard"]) }).strict();

/** D-204: «Перезапустити» / «Видалити» on a card in «Потрібна твоя увага». */
export async function attentionItemAction(raw: unknown): Promise<AttentionResult> {
  const { familyId } = await requireParentAccess();
  try {
    const value = input.parse(raw);
    const result = value.action === "restart" ? await restartAttentionItem(familyId, value.kind, value.id) : await discardAttentionItem(familyId, value.kind, value.id);
    revalidatePath("/parent/studio"); revalidatePath("/parent/studio/presentations");
    return result;
  } catch (error) {
    unstable_rethrow(error);
    const text = error instanceof Error && !/secret|token|api_key|fetch|supabase|postgres|JSON|STUDIO-/i.test(error.message) && error.message.length < 300 ? error.message : "";
    return { status: "error", message: text || "Не вдалося виконати дію. Онови сторінку й спробуй ще раз." };
  }
}
