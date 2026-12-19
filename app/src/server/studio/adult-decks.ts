import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { studioDeckId } from "@/server/decks/lesson-deck";
import { STUDIO_PROJECT } from "./store";

/**
 * D-241: ids of the module decks of adult courses (UA and EN versions). They never go to the child,
 * so lists must not offer «Опублікувати дитині» for them. Reads only small request fields of projects.
 */
export async function adultDeckIds(familyId: string): Promise<Set<string>> {
  const { data, error } = await forFamily(familyId).select("jobs", "id,lessonCount:payload->request->>lessonCount")
    .eq("type", STUDIO_PROJECT).eq("payload->request->>audience", "adult").returns<{ id: string; lessonCount: string | null }[]>();
  if (error) throw new Error("Не вдалося прочитати курси для дорослих.");
  const ids = new Set<string>();
  for (const row of data ?? []) for (let index = 0; index < Math.max(1, Number(row.lessonCount) || 0); index += 1) ids.add(studioDeckId(familyId, row.id, index));
  return ids;
}
