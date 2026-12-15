import "server-only";
import { z } from "zod";
import { confirmUpload } from "@/server/drive/upload";
import { documentId } from "@/server/audiobooks/store";
import { forFamily } from "@/server/db/family-scope";
import { deckLessonOptions } from "./placement";
import { scheduleDeck } from "./lesson-deck";
import { DECK_TYPE, getDeck, updateDeck } from "./store";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { wantsDeckAsIs } from "@/lib/own-deck";

export { wantsDeckAsIs };

async function validatePlacement(familyId: string, subjectId: string, topicId: string | null) {
  if (topicId === null) return;
  z.string().uuid().parse(topicId);
  const options = await deckLessonOptions(familyId, subjectId);
  if (!options.some(item => item.id === topicId)) throw new Error("Вибраний урок недоступний у цьому предметі.");
}

/** The parent's own PPTX is shown slide for slide as it is; the AI only writes and records what the
 * teacher says over each slide (D-197). Repeating the same file in the same subject reuses the deck. */
export async function startOwnDeck(familyId: string, input: { driveId: string; subjectId: string; topicId: string | null; wishes?: string }) {
  const { driveId, subjectId, topicId } = input;
  z.string().uuid().parse(subjectId);
  const scope = forFamily(familyId);
  const subject = await scope.select("subjects", "id").eq("id", subjectId).maybeSingle();
  if (!subject.data) throw new Error("Предмет не знайдено.");
  await validatePlacement(familyId, subjectId, topicId);
  const file = await confirmUpload({ familyId, driveFileId: driveId });
  if (file.format !== "pptx") throw new Error("Для показу слайдів потрібен файл PPTX.");
  const id = documentId(JSON.stringify(["narrated-deck", familyId, subjectId, file.md5Checksum || file.id]));
  const wishes = input.wishes?.trim().slice(0, 4000) || undefined;
  const deck: NarratedDeck = { title: file.name.replace(/\.pptx$/i, ""), driveId, subjectId, topicId, revision: 0, error: "", slides: [], state: "processing", published: false, ...(wishes ? { wishes } : {}) };
  const result = await scope.insert("jobs", { id, type: DECK_TYPE, status: "done", payload: deck });
  if (result.error && result.error.code !== "23505") throw new Error("Не вдалося зберегти презентацію.");
  if (!result.error) { await scheduleDeck(familyId, id); return id; }
  const existing = await getDeck(familyId, id);
  if (!existing) throw new Error("Не вдалося відкрити збережену презентацію.");
  if ((existing.topicId ?? null) !== topicId || (wishes && existing.wishes !== wishes)) {
    if (existing.state === "processing") throw new Error("Ця презентація вже готується. Після завершення можна змінити урок у розділі «Мої презентації».");
    await updateDeck(familyId, id, existing, { topicId, ...(wishes ? { wishes } : {}) });
  }
  if (existing.state === "processing") await scheduleDeck(familyId, id);
  return id;
}

/** Майстерня: a PPTX from the library with «озвуч без змін» goes to the as-is path, not the AI team. */
export async function ownDeckFromMaterial(familyId: string, values: { materialId: string | null; subjectId: string | null; topicId: string | null; idea: string; sourceText: string; voiceAsIs?: boolean; output?: string }) {
  if (!values.materialId || values.output === "practice") return null;
  // An explicit tick decides; without one the wording does («не змінювати», «слайди не чіпати»).
  if (!(values.voiceAsIs ?? wantsDeckAsIs(`${values.idea}\n${values.sourceText}`))) return null;
  const material = await forFamily(familyId).select("materials", "drive_file_id,mime,name,subject_id")
    .eq("id", values.materialId).neq("status", "removed").maybeSingle<{ drive_file_id: string | null; mime: string | null; name: string | null; subject_id: string | null }>();
  if (material.error) throw new Error("Не вдалося прочитати вибраний матеріал.");
  const row = material.data;
  if (!row?.drive_file_id || !(/presentationml/.test(row.mime ?? "") || /\.pptx$/i.test(row.name ?? ""))) return null;
  const subjectId = values.subjectId ?? row.subject_id;
  if (!subjectId) throw new Error("Обери предмет, до якого додати озвучену презентацію.");
  const wishes = [values.idea, values.sourceText].map(s => s.trim()).filter(Boolean).join("\n");
  return startOwnDeck(familyId, { driveId: row.drive_file_id, subjectId, topicId: values.topicId, wishes });
}
