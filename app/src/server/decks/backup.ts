import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { createServiceClient } from "@/server/supabase/clients";
import { DECK_IMAGE_BUCKET } from "./visuals";

/** D-195 (Alex 2026-12-15: «натиснув переробити урок без коментарів, тепер не можу зупинити»):
 * the ready lesson is kept aside before a remake, so stopping the remake brings it back. It is a
 * private storage file, not a database column, so the deck row does not double in size. */
const backupPath = (family: string, id: string) => `deck-backups/${family}/${id}.json`;

export async function saveDeckBackup(family: string, id: string, deck: NarratedDeck) {
  const { error } = await createServiceClient().storage.from(DECK_IMAGE_BUCKET)
    .upload(backupPath(family, id), Buffer.from(JSON.stringify(deck)), { contentType: "application/json", upsert: true });
  if (error) throw new Error("Не вдалося зберегти попередню версію уроку.");
}

export async function loadDeckBackup(family: string, id: string): Promise<NarratedDeck | undefined> {
  const { data, error } = await createServiceClient().storage.from(DECK_IMAGE_BUCKET).download(backupPath(family, id));
  if (error || !data) return undefined;
  try {
    const deck = JSON.parse(await data.text()) as NarratedDeck;
    return deck?.state === "ready" && Array.isArray(deck.slides) ? deck : undefined;
  } catch { return undefined; }
}

export async function removeDeckBackup(family: string, id: string) {
  await createServiceClient().storage.from(DECK_IMAGE_BUCKET).remove([backupPath(family, id)]).catch(() => undefined);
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
