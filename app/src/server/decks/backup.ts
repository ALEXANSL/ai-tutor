import "server-only";
import type { LessonSlide } from "@/lib/lesson-slide-plan";
import type { NarratedDeck } from "@/lib/narrated-deck";
import type { GateIssue } from "@/lib/release-gate";
import { createServiceClient } from "@/server/supabase/clients";
import { storageFailure } from "./pptx-storage";

/** D-195 (Alex 2026-12-15: «натиснув переробити урок без коментарів, тепер не можу зупинити»):
 * the ready lesson is kept aside before a remake, so stopping the remake brings it back. It is a
 * private storage file, not a database column, so the deck row does not double in size.
 * It has a bucket of its own: the picture bucket accepts only pictures and PDF, so until 2026-12-30
 * every copy was refused there and nothing could be brought back. */
export const BACKUP_BUCKET = "deck-backups";
const backupPath = (family: string, id: string) => `${family}/${id}.json`;
const missing = (error: { message: string }) => /bucket not found|not found|does not exist/i.test(error.message);

export async function saveDeckBackup(family: string, id: string, deck: NarratedDeck) {
  const storage = createServiceClient().storage;
  const upload = () => storage.from(BACKUP_BUCKET)
    .upload(backupPath(family, id), Buffer.from(JSON.stringify(deck)), { contentType: "application/json", upsert: true });
  let { error } = await upload();
  if (error && missing(error)) {
    const created = await storage.createBucket(BACKUP_BUCKET, { public: false, allowedMimeTypes: ["application/json"], fileSizeLimit: 20 * 1024 * 1024 });
    if (created.error && !/already exists|duplicate/i.test(created.error.message)) error = created.error;
    else ({ error } = await upload());
  }
  if (error) {
    console.error(`deck ${id} backup failed: ${error.message}`);
    throw storageFailure("Не вдалося зберегти попередню версію уроку", error);
  }
}

export async function loadDeckBackup(family: string, id: string): Promise<NarratedDeck | undefined> {
  const { data, error } = await createServiceClient().storage.from(BACKUP_BUCKET).download(backupPath(family, id));
  if (error || !data) return undefined;
  try {
    const deck = JSON.parse(await data.text()) as NarratedDeck;
    return deck?.state === "ready" && Array.isArray(deck.slides) ? deck : undefined;
  } catch { return undefined; }
}

export async function removeDeckBackup(family: string, id: string) {
  await createServiceClient().storage.from(BACKUP_BUCKET).remove([backupPath(family, id)]).catch(() => undefined);
}

/** 2027-01-01: a repair stopped by its spending limit gave the old lesson back and threw away 32 slides
 * already paid for and corrected. They are kept beside the lesson, and the next repair goes on from them. */
export interface DeckWork { /** planKey of the ready lesson the work began from. */ from: string; slides: LessonSlide[]; issues: GateIssue[] }
const workPath = (family: string, id: string) => `${family}/${id}.work.json`;

export async function saveDeckWork(family: string, id: string, work: DeckWork) {
  const { error } = await createServiceClient().storage.from(BACKUP_BUCKET)
    .upload(workPath(family, id), Buffer.from(JSON.stringify(work)), { contentType: "application/json", upsert: true });
  if (error) console.error(`deck ${id} unfinished repair not kept: ${error.message}`);
}

export async function loadDeckWork(family: string, id: string): Promise<DeckWork | undefined> {
  try {
    const { data, error } = await createServiceClient().storage.from(BACKUP_BUCKET).download(workPath(family, id));
    if (error || !data) return undefined;
    const work = JSON.parse(await data.text()) as DeckWork;
    return typeof work?.from === "string" && Array.isArray(work.slides) && Array.isArray(work.issues) ? work : undefined;
  } catch { return undefined; }
}

export async function removeDeckWork(family: string, id: string) {
  await createServiceClient().storage.from(BACKUP_BUCKET).remove([workPath(family, id)]).catch(() => undefined);
}

/** What the deck becomes when its preparation is stopped. A remade lesson gets its saved version
 * back: as it was, if the remake has not yet written new slide files, otherwise re-laid out from
 * its own text, pictures and voice (free) so the files match it again. Without a saved version the
 * preparation simply stops and can be continued or remade later. */
export function stoppedDeckPatch(current: NarratedDeck, backup: NarratedDeck | undefined): Partial<NarratedDeck> {
  if (backup?.generated?.plan && backup.slides.length) {
    const saved: Partial<NarratedDeck> = { ...backup };
    delete saved.revision;
    const filesUntouched = !current.generated?.pptxReady && !current.slides.length;
    if (filesUntouched) return { ...saved, retry: null };
    return { ...saved, state: "processing", error: "", retry: null, video: null,
      generated: { ...backup.generated, pptxReady: false, layoutOnly: true, layoutChecked: undefined } };
  }
  return { state: "error", retry: null, parentStopped: true, error: "Підготовку зупинено. Можна продовжити з того місця, де вона зупинилась, або переробити урок із зауваженнями." };
}
