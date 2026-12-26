"use server";

import { z } from "zod";
import { requireChild } from "@/server/auth/guards";
import { recordTrainer, TIMES, UKRAINIAN } from "@/server/trainer/store";
import { schoolToday } from "@/lib/eschool";
import type { LanguageProgress } from "@/lib/language-trainer";
import { isFactKey, type FactKey, type TrainerProgress } from "@/lib/times-trainer";

const batches = <T extends z.ZodType>(key: T) => z.array(z.object({
  id: z.string().uuid(),
  finished: z.boolean(),
  round: z.string().max(40).optional(),
  answers: z.array(z.object({ key, correct: z.boolean(), ms: z.number().int().min(0).max(3_600_000) }).strict()).max(20),
}).strict()).min(1).max(20);
const timesBatches = batches(z.string().refine(isFactKey).transform(key => key as FactKey));
// A word may leave the list between releases: such an answer is accepted here and skipped by the trainer.
const languageBatches = batches(z.string().max(120));

/** Saves the child's own answers. The day is the server's: a wrong clock on the tablet changes nothing. */
export async function saveTrainerAction(input: unknown): Promise<{ ok: true; progress: TrainerProgress } | { ok: false; retry: boolean }> {
  const { ctx, profile } = await requireChild();
  const parsed = timesBatches.safeParse(input);
  if (!parsed.success) return { ok: false, retry: false };
  try {
    return { ok: true, progress: await recordTrainer(TIMES, ctx.familyId, profile.id, parsed.data, schoolToday()) };
  } catch {
    return { ok: false, retry: true };
  }
}

/** D-259: the same for the Ukrainian spelling trainer. */
export async function saveLanguageTrainerAction(input: unknown): Promise<{ ok: true; progress: LanguageProgress } | { ok: false; retry: boolean }> {
  const { ctx, profile } = await requireChild();
  const parsed = languageBatches.safeParse(input);
  if (!parsed.success) return { ok: false, retry: false };
  try {
    return { ok: true, progress: await recordTrainer(UKRAINIAN, ctx.familyId, profile.id, parsed.data, schoolToday()) };
  } catch {
    return { ok: false, retry: true };
  }
}
