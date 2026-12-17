import "server-only";
import { createHash } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";
import { DECK_TYPE } from "@/server/decks/store";
import { STUDIO_PROJECT } from "./store";
import { autoTopicIds, needsAutoLink, TOPIC_LINKS_VERSION, type TopicLink, type TopicLinks } from "@/lib/topic-links";
import type { AheadBaseTopic, PreparedWork } from "@/lib/subject-ahead";

/** D-212: which textbook topics each lesson and presentation covers, one small row per family (like the YouTube settings). */
export const TOPIC_LINKS_TYPE = "studio.topic_links";
/** Works whose slides are read per page open: the first open after many new lessons only catches up gradually. */
const AUTO_PER_RUN = 10;

function rowId(familyId: string) {
  const h = createHash("sha256").update(`${familyId}:${TOPIC_LINKS_TYPE}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function readTopicLinks(familyId: string): Promise<TopicLinks> {
  const { data } = await forFamily(familyId).select("jobs", "payload").eq("type", TOPIC_LINKS_TYPE).eq("id", rowId(familyId)).maybeSingle<{ payload: TopicLinks | null }>();
  return { works: data?.payload?.works ?? {} };
}

/** Merges the given links into the stored ones (read again just before writing, so other writes are kept). */
export async function saveTopicLinks(familyId: string, changes: Record<string, TopicLink>) {
  if (!Object.keys(changes).length) return;
  const current = await readTopicLinks(familyId);
  const works = { ...current.works };
  // An automatic guess never replaces a checked or a parent's link written in the meantime.
  for (const [id, link] of Object.entries(changes)) if (link.by !== "auto" || needsAutoLink(works[id])) works[id] = link;
  const { error } = await forFamily(familyId).upsert("jobs", [{ id: rowId(familyId), type: TOPIC_LINKS_TYPE, status: "done", payload: { works } }], "id");
  if (error) throw new Error("Не вдалося зберегти зв'язки уроків із темами.");
}

interface DeckEvidenceRow { id: string; title: string | null; topicId: string | null; slides: { heading?: string | null; title?: string | null }[] | null }
interface ProjectEvidenceRow { id: string; title: string | null; topicId: string | null; plan: { title?: string; lessons?: { title?: string; topics?: string[] }[] } | null }

/**
 * Lessons and presentations of a subject that were never looked at: what their slides and plans say
 * decides the textbook topics (free, no model call). Bounded per run; the result is stored, so each
 * work is read once.
 */
export async function autoLinkWorks(familyId: string, works: readonly PreparedWork[], topics: readonly AheadBaseTopic[], links: TopicLinks): Promise<Record<string, TopicLink>> {
  // Only finished works: a lesson still being written has no plan or slides to read yet.
  const pending = works.filter(work => work.state === "done" && needsAutoLink(links.works[work.id])).slice(0, AUTO_PER_RUN);
  if (!pending.length || !topics.length) return {};
  const scope = forFamily(familyId);
  const deckIds = pending.filter(work => work.kind === "deck").map(work => work.id);
  const projectIds = pending.filter(work => work.kind === "lesson").map(work => work.id);
  const [decks, projects] = await Promise.all([
    deckIds.length ? scope.select("jobs", "id,title:payload->>title,topicId:payload->>topicId,slides:payload->generated->plan->slides").eq("type", DECK_TYPE).in("id", deckIds).returns<DeckEvidenceRow[]>() : Promise.resolve({ data: [] as DeckEvidenceRow[], error: null }),
    projectIds.length ? scope.select("jobs", "id,title:payload->request->>title,topicId:payload->request->>topicId,plan:payload->plan").eq("type", STUDIO_PROJECT).in("id", projectIds).returns<ProjectEvidenceRow[]>() : Promise.resolve({ data: [] as ProjectEvidenceRow[], error: null }),
  ]);
  if (decks.error || projects.error) return {};
  // A lesson tied to a topic outside the plan (an older copy of the same textbook lesson): its title says which one.
  const known = new Set(topics.map(topic => topic.id));
  const otherIds = [...new Set([...(decks.data ?? []), ...(projects.data ?? [])].map(row => row.topicId).filter((id): id is string => !!id && !known.has(id)))];
  const otherTitles = new Map<string, string>();
  if (otherIds.length) {
    const { data } = await scope.select("topics", "id,title").in("id", otherIds).returns<{ id: string; title: string }[]>();
    for (const row of data ?? []) otherTitles.set(row.id, row.title);
  }
  const at = new Date().toISOString();
  const result: Record<string, TopicLink> = {};
  const lines = (values: (string | null | undefined)[]) => values.map(value => (value ?? "").trim()).filter(Boolean);
  for (const row of decks.data ?? []) {
    const titles = lines([row.topicId ? otherTitles.get(row.topicId) : null, row.title]);
    const headings = lines((Array.isArray(row.slides) ? row.slides : []).map(slide => slide?.heading ?? slide?.title));
    result[row.id] = { ids: autoTopicIds({ titles, headings }, topics), by: "auto", v: TOPIC_LINKS_VERSION, at };
  }
  for (const row of projects.data ?? []) {
    const lessons = Array.isArray(row.plan?.lessons) ? row.plan!.lessons! : [];
    const titles = lines([row.topicId ? otherTitles.get(row.topicId) : null, row.title, row.plan?.title, ...lessons.map(lesson => lesson?.title)]);
    const headings = lines(lessons.flatMap(lesson => Array.isArray(lesson?.topics) ? lesson.topics : []));
    result[row.id] = { ids: autoTopicIds({ titles, headings }, topics), by: "auto", v: TOPIC_LINKS_VERSION, at };
  }
  await saveTopicLinks(familyId, result).catch(error => console.error(`topic links: ${(error as Error).message}`));
  return result;
}
