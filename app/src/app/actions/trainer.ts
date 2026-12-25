"use server";

import { z } from "zod";
import { requireChild } from "@/server/auth/guards";
import { recordTrainer } from "@/server/trainer/store";
import { schoolToday } from "@/lib/eschool";
import { isFactKey, type FactKey, type TrainerProgress } from "@/lib/times-trainer";

const batchesSchema = z.array(z.object({
  id: z.string().uuid(),
  finished: z.boolean(),
  answers: z.array(z.object({ key: z.string().refine(isFactKey).transform(key => key as FactKey), correct: z.boolean(), ms: z.number().int().min(0).max(3_600_000) }).strict()).max(20),
}).strict()).min(1).max(20);

/** Saves the child's own answers. The day is the server's: a wrong clock on the tablet changes nothing. */
export async function saveTrainerAction(input: unknown): Promise<{ ok: true; progress: TrainerProgress } | { ok: false; retry: boolean }> {
  const { ctx, profile } = await requireChild();
  const parsed = batchesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, retry: false };
  try {
    return { ok: true, progress: await recordTrainer(ctx.familyId, profile.id, parsed.data, schoolToday()) };
  } catch {
    return { ok: false, retry: true };
  }
}
