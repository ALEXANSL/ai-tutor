import "server-only";
import { resumeGate } from "@/lib/release-gate";
import { forFamily } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { DECK_TYPE, WORK_TYPE, getDeck, pdfPath, pptxPath, updateDeck } from "@/server/decks/store";
import { PPTX_BUCKET } from "@/server/decks/pptx-storage";
import { loadDeckBackup, removeDeckBackup, stoppedDeckPatch } from "@/server/decks/backup";
import { scheduleDeck } from "@/server/decks/lesson-deck";
import { readStudioProject, STUDIO_PROJECT, STUDIO_STEP } from "./store";
import { resumeStudio } from "./workflow";
import { kickStudio } from "./wake";

/**
 * D-204 (Alex 2026-12-16): «Потрібна твоя увага» keeps stopped lessons forever, even after the
 * parent made a new one. Each card there can now be restarted or removed in one click.
 * Only stopped work is touched: a lesson the child sees or a video on YouTube is never deleted.
 */
export type AttentionKind = "lesson" | "presentation";
export type AttentionResult = { status: "ok"; message: string } | { status: "error"; message: string };

const STOPPED = ["failed", "paused", "needs_changes"];
const ok = (message: string): AttentionResult => ({ status: "ok", message });
const fail = (message: string): AttentionResult => ({ status: "error", message });

export async function restartAttentionItem(familyId: string, kind: AttentionKind, id: string): Promise<AttentionResult> {
  if (kind === "presentation") {
    const deck = await getDeck(familyId, id);
    if (!deck) return fail("Презентацію вже видалено. Онови сторінку.");
    if (deck.state !== "error") return ok("Презентація вже готується або готова.");
    await updateDeck(familyId, id, deck, { state: "processing", error: "", retry: null, ...(deck.gate?.status === "held" ? { gate: resumeGate(deck.gate) } : {}) });
    await scheduleDeck(familyId, id);
    return ok("Підготовку презентації запущено знову.");
  }
  const project = await readStudioProject(familyId, id);
  if (!project) return fail("Урок уже видалено. Онови сторінку.");
  if (!STOPPED.includes(project.state)) return ok("Урок уже готується або готовий.");
  const pending = project.pendingModelCall;
  // The same choice the lesson page offers, made for the parent: fix the reviewer's notes,
  // ask the model again after a lost answer, or continue from the saved step.
  const command = project.state === "needs_changes" ? "revise"
    : pending && !pending.billed ? "restart"
    : pending?.billed && project.failureDiagnostic?.category === "content" && project.state === "failed" ? "regenerate"
    : "retry";
  await resumeStudio(familyId, id, project.revision, command);
  kickStudio(familyId, id);
  return ok(command === "revise" ? "Запустили виправлення зауважень рецензента." : "Підготовку уроку запущено знову з місця зупинки.");
}

export async function discardAttentionItem(familyId: string, kind: AttentionKind, id: string): Promise<AttentionResult> {
  const scope = forFamily(familyId);
  if (kind === "presentation") {
    const deck = await getDeck(familyId, id);
    if (!deck) return ok("Презентацію вже видалено.");
    if (deck.state !== "error") return fail("Видалити тут можна лише зупинену підготовку. Ця презентація вже готується або готова.");
    // A failed remake of a ready lesson: bring the ready lesson back instead of deleting it.
    const backup = await loadDeckBackup(familyId, id);
    if (backup) {
      const patch = stoppedDeckPatch(deck, backup);
      await updateDeck(familyId, id, deck, patch);
      await removeDeckBackup(familyId, id);
      if (patch.state === "processing") await scheduleDeck(familyId, id);
      return ok("Невдалу переробку прибрано, попередню готову версію уроку повернуто.");
    }
    if (deck.published || deck.youtube?.videoId) return fail("Цей урок уже бачить дитина або він є на YouTube, тому його не видаляємо. Натисни «Перезапустити» або відкрий картку.");
    const work = await scope.delete("jobs").eq("type", WORK_TYPE).eq("dedupe_key", `${WORK_TYPE}:${id}`);
    const row = await scope.delete("jobs").eq("type", DECK_TYPE).eq("id", id);
    if (work.error || row.error) throw new Error("Не вдалося видалити презентацію. Спробуй ще раз.");
    await createServiceClient().storage.from(PPTX_BUCKET).remove([pptxPath(familyId, id), pdfPath(familyId, id)]).catch(() => undefined);
    return ok("Зупинену презентацію видалено.");
  }
  const project = await readStudioProject(familyId, id);
  if (!project) return ok("Урок уже видалено.");
  if (!STOPPED.includes(project.state)) return fail("Видалити тут можна лише зупинену підготовку. Цей урок уже готується або готовий.");
  if (project.publication) return fail("Попередню версію цього уроку вже бачить дитина, тому його не видаляємо. Відкрий картку, щоб виправити або сховати урок.");
  const steps = await scope.delete("jobs").eq("type", STUDIO_STEP).eq("payload->>projectId", id).neq("status", "running");
  const units = await scope.delete("jobs").eq("type", "studio.unit").eq("payload->>projectId", id);
  const row = await scope.delete("jobs").eq("type", STUDIO_PROJECT).eq("id", id);
  if (steps.error || units.error || row.error) throw new Error("Не вдалося видалити урок. Спробуй ще раз.");
  return ok("Зупинений урок видалено.");
}
