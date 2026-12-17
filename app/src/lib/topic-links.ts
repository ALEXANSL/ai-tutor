import { normalizedSchoolSubject } from "./eschool";
import { quotedWorks, sameWork } from "./eschool-topic-focus";
import { titleTopicMatches, type AheadBaseTopic } from "./subject-ahead";

/**
 * D-212 (Alex 2026-12-17): a ready lesson must count for its textbook topic even when its own title
 * does not say so. Lessons made from a homework or a diary line carry generic titles
 * («Добро, милосердя… як самому виконати завдання про різдвяну казку») while the slides are about
 * «Вертеп Маленького Хлопчика», so «Наперед за підручником» offered the topic again and a second,
 * paid lesson could be made. Deterministic and free: no model calls.
 */
export const TOPIC_LINKS_VERSION = 1;

/** What a lesson or a presentation says about itself: titles first (the most telling first), then slide headings. */
export interface WorkEvidence { titles: string[]; headings: string[] }

/** At most this many topics for one lesson (a work split over several textbook lessons). */
const MAX_LINKS = 4;

/** The textbook topics a lesson covers, or [] when it cannot be told safely. */
export function autoTopicIds(evidence: WorkEvidence, topics: readonly AheadBaseTopic[]): string[] {
  if (!topics.length) return [];
  for (const title of evidence.titles) {
    const matched = titleTopicMatches(title, topics);
    if (matched.length) return matched.slice(0, MAX_LINKS);
  }
  return byQuotedWork(evidence, topics);
}

/** The literary work the lesson keeps naming in its titles and headings, mapped to the textbook topics about it. */
function byQuotedWork(evidence: WorkEvidence, topics: readonly AheadBaseTopic[]): string[] {
  const lines = [...evidence.titles.map(text => ({ key: ` ${normalizedSchoolSubject(text)} `, weight: 2 })), ...evidence.headings.map(text => ({ key: ` ${normalizedSchoolSubject(text)} `, weight: 1 }))];
  // Each work named in a topic title («Вертеп Маленького Хлопчика»), scored by the lesson lines that mention it, quoted or not.
  const scores: { work: string; score: number; ids: string[] }[] = [];
  for (const topic of topics) for (const work of quotedWorks(topic.title)) {
    if (work.split(" ").length < 2 && work.length < 8) continue;
    const existing = scores.find(entry => sameWork(entry.work, work));
    if (existing) { if (!existing.ids.includes(topic.id)) existing.ids.push(topic.id); continue; }
    const score = lines.reduce((sum, line) => sum + (line.key.includes(` ${work} `) ? line.weight : 0), 0);
    scores.push({ work, score, ids: [topic.id] });
  }
  const ranked = scores.filter(entry => entry.score > 0).sort((a, b) => b.score - a.score);
  const best = ranked[0];
  // One clear work, named more than once, at least twice as often as any other work.
  if (!best || best.score < 2 || (ranked[1] && ranked[1].score * 2 > best.score) || best.ids.length > MAX_LINKS) return [];
  return best.ids;
}

/**
 * How a lesson is tied to textbook topics, kept apart from the lesson itself (one small row per family),
 * so a running lesson is never rewritten. `auto`: guessed here, added to the lesson's own links.
 * `audit` (Claude's one-off check of all lessons, 2026-12-17) and `parent` (Alex's own choice): exactly
 * these topics, even none, replacing the lesson's own links, which were sometimes wrong.
 */
export interface TopicLink { ids: string[]; by: "auto" | "audit" | "parent"; v: number; at: string }
export interface TopicLinks { works: Record<string, TopicLink> }

/** The topics of a work and whether they are final (no guessing by title afterwards). */
export function linkedTopicIds(own: readonly string[], link: TopicLink | undefined): { ids: string[]; pinned: boolean } {
  if (link && link.by !== "auto") return { ids: [...link.ids], pinned: true };
  return { ids: [...new Set([...own, ...(link?.ids ?? [])])], pinned: false };
}

/** Works whose automatic link is missing or older than this version (audit and parent links are kept). */
export function needsAutoLink(link: TopicLink | undefined) {
  return !link || (link.by === "auto" && link.v < TOPIC_LINKS_VERSION);
}

/** The parent ties a lesson to one more topic, or unties it: the result is the parent's own, final choice. */
export function withParentLink(current: readonly string[], topicId: string, on: boolean, at: string): TopicLink {
  const ids = on ? [...new Set([...current, topicId])] : current.filter(id => id !== topicId);
  return { ids, by: "parent", v: TOPIC_LINKS_VERSION, at };
}
