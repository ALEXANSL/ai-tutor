import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { schoolId } from "@/server/eschool/store";
import { applyAnswers, emptyProgress, type TrainerAnswer, type TrainerProgress } from "@/lib/times-trainer";

/** D-258: one row per child, kept in `jobs` like the school diary, so no migration is needed. */
export const TIMES_TRAINER = "trainer.times";
const KEEP_BATCHES = 40;
interface TrainerDoc { version: 1; revision: number; childId: string; progress: TrainerProgress; batches: string[] }
export interface TrainerBatch { id: string; answers: TrainerAnswer[]; finished: boolean }

async function read(familyId: string, childId: string) {
  const id = schoolId(TIMES_TRAINER, familyId, childId);
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("id", id).eq("type", TIMES_TRAINER).maybeSingle<{ payload: TrainerDoc }>();
  if (error) throw new Error("Не вдалося відкрити зоряну карту.");
  return { id, doc: data?.payload?.version === 1 ? data.payload : null };
}

export async function readTrainer(familyId: string, childId: string): Promise<TrainerProgress> {
  return (await read(familyId, childId)).doc?.progress ?? emptyProgress();
}

/** Adds answers once: a batch sent again after a lost reply changes nothing, and two devices do not overwrite each other. */
export async function recordTrainer(familyId: string, childId: string, batches: readonly TrainerBatch[], today: string): Promise<TrainerProgress> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { id, doc } = await read(familyId, childId);
    const fresh = batches.filter((batch, i) => !doc?.batches.includes(batch.id) && batches.findIndex(item => item.id === batch.id) === i);
    if (!fresh.length) return doc?.progress ?? emptyProgress();
    const next: TrainerDoc = {
      version: 1, revision: (doc?.revision ?? 0) + 1, childId,
      progress: fresh.reduce((progress, batch) => applyAnswers(progress, batch.answers, today, batch.finished), doc?.progress ?? emptyProgress()),
      batches: [...(doc?.batches ?? []), ...fresh.map(batch => batch.id)].slice(-KEEP_BATCHES),
    };
    const scope = forFamily(familyId);
    if (!doc) {
      const { error } = await scope.insert("jobs", { id, type: TIMES_TRAINER, status: "done", payload: next });
      if (!error) return next.progress;
      if (error.code !== "23505") break;
    } else {
      const { data, error } = await scope.update("jobs", { payload: next }).eq("id", id).eq("type", TIMES_TRAINER).eq("payload->>revision", String(doc.revision)).select("id").maybeSingle<{ id: string }>();
      if (error) break;
      if (data) return next.progress;
    }
  }
  throw new Error("Не вдалося зберегти зоряну карту.");
}
