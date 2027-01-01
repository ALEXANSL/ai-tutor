import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { DECK_TYPE } from "@/server/decks/store";
import { STUDIO_PROJECT } from "./store";
import { subjectBaseTopics } from "./week-prep";
import { aheadPlan, schoolTopicDates, textbookTail, topicOfTitle, worksByTopic, type AheadBaseTopic, type PreparedState, type PreparedWork } from "@/lib/subject-ahead";
import { linkedTopicIds, type TopicLinks } from "@/lib/topic-links";
import { autoLinkWorks, readTopicLinks } from "./topic-links";
import type { SchoolEntryView } from "@/lib/eschool";

interface ProjectRow { id: string; title: string | null; subjectId: string; state: string; topicId: string | null; publication: { lessons?: { topicId?: string }[] } | null }
interface DeckRow { id: string; title: string | null; subjectId: string; state: string | null; topicId: string | null; digest: string | null }

const projectState = (state: string): PreparedState => ["ready", "published"].includes(state) ? "done" : ["failed", "paused", "needs_changes"].includes(state) ? "stuck" : "preparing";
const deckState = (state: string | null): PreparedState => state === "ready" ? "done" : state === "error" ? "stuck" : "preparing";

/** D-194: every lesson project and presentation of these subjects, read from small columns only (D-191).
 * D-212: with the topics each work was tied to by the audit, the parent or the automatic check. */
export async function preparedWorks(familyId: string, subjects: readonly { id: string; name: string }[], links?: TopicLinks): Promise<Map<string, PreparedWork[]>> {
  const result = new Map<string, PreparedWork[]>(subjects.map(subject => [subject.id, []]));
  if (!subjects.length) return result;
  const ids = subjects.map(subject => subject.id);
  const names = new Map(subjects.map(subject => [subject.id, subject.name]));
  const scope = forFamily(familyId);
  const [projects, decks, stored] = await Promise.all([
    scope.select("jobs", "id,title:payload->request->>title,subjectId:payload->request->>subjectId,state:payload->>state,topicId:payload->request->>topicId,publication:payload->publication")
      .eq("type", STUDIO_PROJECT).eq("payload->>version", "1").in("payload->request->>subjectId", ids).order("created_at", { ascending: false }).limit(600).returns<ProjectRow[]>(),
    scope.select("jobs", "id,title:deck_card->>title,subjectId:deck_card->>subjectId,state:deck_card->>state,topicId:deck_card->>topicId,digest:deck_card->>digestTitle")
      .eq("type", DECK_TYPE).in("deck_card->>subjectId", ids).order("created_at", { ascending: false }).limit(600).returns<DeckRow[]>(),
    links ? Promise.resolve(links) : readTopicLinks(familyId).catch(() => ({ works: {} }) as TopicLinks),
  ]);
  const tied = (id: string, own: string[]) => { const { ids, pinned } = linkedTopicIds(own, stored.works[id]); return { topicIds: ids, pinned }; };
  if (projects.error || decks.error) throw new Error("Не вдалося перевірити вже підготовлені уроки.");
  for (const row of projects.data ?? []) {
    const name = names.get(row.subjectId) ?? "";
    result.get(row.subjectId)?.push({ kind: "lesson", id: row.id, title: topicOfTitle(row.title ?? "", name), state: projectState(row.state), href: `/parent/studio/${row.id}`,
      ...tied(row.id, [row.topicId, ...(row.publication?.lessons ?? []).map(lesson => lesson.topicId)].filter((id): id is string => !!id)) });
  }
  for (const row of decks.data ?? []) {
    if (row.digest) continue;
    result.get(row.subjectId)?.push({ kind: "deck", id: row.id, title: (row.title ?? "").trim(), state: deckState(row.state), href: `/parent/studio/presentations/${row.id}`, ...tied(row.id, row.topicId ? [row.topicId] : []) });
  }
  return result;
}

/** The textbook plan of a subject: base lessons in curriculum order (without lessons the Майстерня published
 * itself), then the textbook's own later topics that have no base lesson yet (e.g. maths part 2). */
export async function subjectPlanTopics(familyId: string, subjectId: string): Promise<AheadBaseTopic[]> {
  const scope = forFamily(familyId);
  const [topics, packages, books] = await Promise.all([
    subjectBaseTopics(familyId, subjectId),
    scope.select("literature_v3_packages", "id").eq("subject_id", subjectId).like("package_key", "studio.%").returns<{ id: string }[]>(),
    scope.select("materials", "id,title,name").eq("subject_id", subjectId).eq("kind", "textbook").eq("use_in_lessons", true).in("status", ["ready", "ready_partial"]).returns<{ id: string; title: string | null; name: string }[]>(),
  ]);
  const packageIds = (packages.data ?? []).map(row => row.id);
  const own = new Set<string>();
  if (packageIds.length) {
    const { data } = await scope.select("literature_v3_lessons", "topic_id").in("package_id", packageIds).returns<{ topic_id: string | null }[]>();
    for (const row of data ?? []) if (row.topic_id) own.add(row.topic_id);
  }
  const base = topics.filter(topic => !own.has(topic.id));
  const bookIds = (books.data ?? []).map(row => row.id);
  if (!bookIds.length) return base;
  const { data: bookTopics } = await scope.select("topics", "id,title,page_from,page_to,sort_order,material_id").eq("subject_id", subjectId).in("material_id", bookIds)
    .returns<{ id: string; title: string; page_from: number | null; page_to: number | null; sort_order: number; material_id: string }[]>();
  const bookOrder = new Map((books.data ?? []).map(row => [row.id, row.title || row.name]));
  return textbookTail(base, (bookTopics ?? []).map(row => ({ id: row.id, title: row.title, pageFrom: row.page_from, pageTo: row.page_to, href: null, materialId: row.material_id, book: bookOrder.get(row.material_id) ?? "", order: row.sort_order })));
}

/** «Наперед за підручником» of one subject: the plan, what is prepared, where school is. */
export async function subjectAhead(familyId: string, subject: { id: string; name: string }, entries: readonly SchoolEntryView[], today: string, subjectOf: (view: SchoolEntryView) => string | null) {
  const [topics, links] = await Promise.all([subjectPlanTopics(familyId, subject.id), readTopicLinks(familyId).catch(() => ({ works: {} }) as TopicLinks)]);
  let works = (await preparedWorks(familyId, [subject], links)).get(subject.id) ?? [];
  // D-212: finished lessons never looked at are read once (slides, plan) to find the topics they really cover.
  const added = await autoLinkWorks(familyId, works, topics, links).catch(error => { console.error(`topic links: ${(error as Error).message}`); return {}; });
  if (Object.keys(added).length) works = (await preparedWorks(familyId, [subject], { works: { ...links.works, ...added } })).get(subject.id) ?? [];
  const byTopic = worksByTopic(works, topics);
  const school = schoolTopicDates(entries.filter(view => subjectOf(view) === subject.id), topics, today);
  return { ...aheadPlan(topics, byTopic, school), works };
}
