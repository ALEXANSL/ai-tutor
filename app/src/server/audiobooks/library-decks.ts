import "server-only";
import { cleanLabel, type LibraryDeck } from "@/lib/library-shelves";
import { forFamily } from "@/server/db/family-scope";
import { ttlCache } from "@/server/cache/ttl";
import { DECK_TYPE } from "@/server/decks/store";
import { getActiveImportedLessonsForTopics } from "@/server/subjects/queries";

interface Row { id: string; title: string; subjectId: string; topicId: string | null; updated_at: string }
interface Subject { id: string; name_uk: string; kind: string; group_id: string | null }

// D-191. Publication and subject visibility stay live. Cache only the audience
// of a specific revision, in small batches. Never put a deck payload in memory.
// The key holds updated_at, which a trigger moves on every write, so an entry cannot go
// stale; the lookup reads whole payloads (about 1.6 s), so keep it for a day.
const childIds = ttlCache<Set<string>>(24 * 60 * 60_000, 64);
async function eligible(family: string, rows: Row[]) {
  const ids = new Set<string>();
  const sorted = [...rows].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < sorted.length; i += 100) {
    const batch = sorted.slice(i, i + 100);
    const key = JSON.stringify([family, batch.map(r => [r.id, r.updated_at])]);
    const allowed = await childIds.get(key, async () => {
      const { data, error } = await forFamily(family)
        .select("jobs", "id,updated_at,audience:payload->generated->course->>audience,news:payload->generated->course->>news")
        .eq("type", DECK_TYPE).in("id", batch.map(row => row.id))
        .returns<{ id: string; updated_at: string; audience: string | null; news: string | null }[]>();
      if (error) throw new Error("Не вдалося перевірити презентації.");
      const versions = new Map(batch.map(r => [r.id, r.updated_at]));
      return new Set((data ?? []).filter(r => !r.audience && !r.news && versions.get(r.id) === r.updated_at).map(r => r.id));
    });
    for (const id of allowed) ids.add(id);
  }
  return rows.filter(r => ids.has(r.id));
}

/** List metadata only. The presentation page still authorizes every open. */
export async function libraryDecks(family: string): Promise<LibraryDeck[]> {
  const scope = forFamily(family);
  const [decks, subjects, groups] = await Promise.all([
    scope.select("jobs", "id,updated_at,title:deck_card->>title,subjectId:deck_card->>subjectId,topicId:deck_card->>topicId")
      .eq("type", DECK_TYPE).eq("deck_card->>published", "true").eq("deck_card->>state", "ready").eq("deck_card->>digest", "false")
      .order("created_at", { ascending: false }).returns<Row[]>(),
    scope.select("subjects", "id,name_uk,kind,group_id").eq("active", true).eq("is_stub", false).returns<Subject[]>(),
    scope.select("course_groups", "id").eq("active", true).returns<{ id: string }[]>(),
  ]);
  if (decks.error || subjects.error || groups.error) throw new Error("Презентації тимчасово недоступні.");
  const active = new Set(groups.data?.map(g => g.id));
  const names = new Map(subjects.data?.filter(s => s.kind !== "course" || !s.group_id || active.has(s.group_id)).map(s => [s.id, s.name_uk]));
  const rows = await eligible(family, (decks.data ?? []).filter(r => names.has(r.subjectId)));
  const ids = [...new Set(rows.flatMap(r => r.topicId ? [r.topicId] : []))];
  const topics = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const [lessons, links] = await Promise.all([
      getActiveImportedLessonsForTopics(family, batch),
      scope.select("topics", "id,subject_id").in("id", batch).returns<{ id: string; subject_id: string }[]>(),
    ]);
    for (const t of links.data ?? []) if (lessons.has(t.id)) topics.set(t.id, t.subject_id);
  }
  return rows.filter(r => !r.topicId || topics.get(r.topicId) === r.subjectId)
    .map(r => ({ id: r.id, title: cleanLabel(r.title) || "Презентація", subject: names.get(r.subjectId)! }));
}
