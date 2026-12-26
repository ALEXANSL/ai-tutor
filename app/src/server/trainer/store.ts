import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { schoolId } from "@/server/eschool/store";
import { applyLanguage, emptyLanguage, type LanguageAnswer, type LanguageProgress } from "@/lib/language-trainer";
import { applyAnswers, emptyProgress, type TrainerAnswer, type TrainerProgress } from "@/lib/times-trainer";

/** D-258, D-259: one row per child and trainer, kept in `jobs` like the school diary, so no migration is needed. */
interface Trainer<P, A> { type: string; empty: () => P; apply: (progress: P, answers: readonly A[], today: string, finished: boolean, round?: string) => P }
export const TIMES: Trainer<TrainerProgress, TrainerAnswer> = { type: "trainer.times", empty: emptyProgress, apply: applyAnswers };
export const UKRAINIAN: Trainer<LanguageProgress, LanguageAnswer> = { type: "trainer.ukrainian", empty: emptyLanguage, apply: applyLanguage };
const KEEP_BATCHES = 40;
interface TrainerDoc<P> { version: 1; revision: number; childId: string; progress: P; batches: string[] }
export interface TrainerBatch<A> { id: string; answers: A[]; finished: boolean; /** The round the answers belong to; one round may be saved in parts. */ round?: string }

async function read<P, A>({ type }: Trainer<P, A>, familyId: string, childId: string) {
  const id = schoolId(type, familyId, childId);
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("id", id).eq("type", type).maybeSingle<{ payload: TrainerDoc<P> }>();
  if (error) throw new Error("Не вдалося відкрити зоряну карту.");
  return { id, doc: data?.payload?.version === 1 ? data.payload : null };
}

export async function readTrainer<P, A>(trainer: Trainer<P, A>, familyId: string, childId: string): Promise<P> {
  return (await read(trainer, familyId, childId)).doc?.progress ?? trainer.empty();
}

/** Adds answers once: a batch sent again after a lost reply changes nothing, and two devices do not overwrite each other. */
export async function recordTrainer<P, A>(trainer: Trainer<P, A>, familyId: string, childId: string, batches: readonly TrainerBatch<A>[], today: string): Promise<P> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { id, doc } = await read(trainer, familyId, childId);
    const fresh = batches.filter((batch, i) => !doc?.batches.includes(batch.id) && batches.findIndex(item => item.id === batch.id) === i);
    if (!fresh.length) return doc?.progress ?? trainer.empty();
    const next: TrainerDoc<P> = {
      version: 1, revision: (doc?.revision ?? 0) + 1, childId,
      progress: fresh.reduce((progress, batch) => trainer.apply(progress, batch.answers, today, batch.finished, batch.round), doc?.progress ?? trainer.empty()),
      batches: [...(doc?.batches ?? []), ...fresh.map(batch => batch.id)].slice(-KEEP_BATCHES),
    };
    const scope = forFamily(familyId);
    if (!doc) {
      const { error } = await scope.insert("jobs", { id, type: trainer.type, status: "done", payload: next });
      if (!error) return next.progress;
      if (error.code !== "23505") break;
    } else {
      const { data, error } = await scope.update("jobs", { payload: next }).eq("id", id).eq("type", trainer.type).eq("payload->>revision", String(doc.revision)).select("id").maybeSingle<{ id: string }>();
      if (error) break;
      if (data) return next.progress;
    }
  }
  throw new Error("Не вдалося зберегти зоряну карту.");
}
