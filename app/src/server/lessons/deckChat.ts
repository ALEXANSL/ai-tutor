import "server-only";
import { forFamily } from "@/server/db/family-scope";

/** The narrated lesson a conversation belongs to when the lesson has no textbook topic. */
export interface DeckChatRef { id: string; title: string }

/** The child's chat about one lesson, `null` before the first question. Throws when it cannot be read. */
export async function findDeckChat(familyId: string, childProfileId: string, deckId: string): Promise<string | null> {
  const { data, error } = await forFamily(familyId).select("chats", "id").eq("kind", "deck")
    .eq("child_profile_id", childProfileId).eq("deck_id", deckId).maybeSingle<{ id: string }>();
  if (error) throw new Error(`reading the lesson chat failed: ${error.message}`);
  return data?.id ?? null;
}

/** Such chats need migration 20261224180000. Without it the dialogue is not offered, the lesson is untouched. */
export const deckChatAvailable = (familyId: string, childProfileId: string, deckId: string) =>
  findDeckChat(familyId, childProfileId, deckId).then(() => true, () => false);

export async function getOrCreateDeckChat(familyId: string, childProfileId: string, subjectId: string, deck: DeckChatRef): Promise<string> {
  const existing = await findDeckChat(familyId, childProfileId, deck.id);
  if (existing) return existing;
  const { data, error } = await forFamily(familyId).client.from("chats")
    .insert({ family_id: familyId, child_profile_id: childProfileId, kind: "deck", subject_id: subjectId, deck_id: deck.id, title: deck.title.slice(0, 200) })
    .select("id").single<{ id: string }>();
  if (data) return data.id;
  // The other device, or voice beside text, was first.
  const other = error?.code === "23505" ? await findDeckChat(familyId, childProfileId, deck.id) : null;
  if (!other) throw new Error(`creating the lesson chat failed: ${error?.message}`);
  return other;
}
