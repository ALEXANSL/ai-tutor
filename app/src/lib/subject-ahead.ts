import { schoolTopicMatches } from "./eschool-topic-focus";
import type { SchoolEntry, SchoolEntryView } from "./eschool";
import { SCHOOL_PREP_MINUTES } from "./school-week";

/**
 * D-194 (Alex 2026-12-15): what is already prepared for each topic of a subject, so the week
 * plan and «Наперед за підручником» never offer a second, alternative lesson of a prepared topic,
 * and the next textbook topics after the last prepared / last school one can be prepared in bulk.
 * Deterministic and free: no model calls.
 */
/** Topics of one subject in one launch of «Наперед за підручником». */
export const SUBJECT_AHEAD_MAX = 20;

export type PreparedState = "done" | "preparing" | "stuck";
/** A lesson project or a presentation of the subject, with the base topics it names. */
export interface PreparedWork {
  kind: "lesson" | "deck"; id: string; title: string; state: PreparedState; href: string; topicIds: string[];
  /** D-212: the topics were checked (audit) or chosen by the parent: never guess others from the title. */
  pinned?: boolean;
}
export interface AheadBaseTopic { id: string; title: string; pageFrom: number | null; pageTo: number | null; href: string | null; /** The textbook these pages belong to. */ materialId?: string }

const STATE_ORDER: Record<PreparedState, number> = { done: 0, preparing: 1, stuck: 2 };
/** The best work per topic: a ready one beats one in progress, which beats a stuck one. */
export function bestWork(works: readonly PreparedWork[]): PreparedWork | null {
  return [...works].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || Number(a.kind === "lesson") - Number(b.kind === "lesson"))[0] ?? null;
}

/** «Математика: Круг. Площа круга + ДЗ» → «Круг. Площа круга»: the topic part of a week-plan title. */
export function topicOfTitle(title: string, subjectName: string) {
  let value = title.trim();
  const colon = value.indexOf(":");
  if (colon > 0 && value.slice(0, colon).trim().toLocaleLowerCase("uk") === subjectName.trim().toLocaleLowerCase("uk")) value = value.slice(colon + 1).trim();
  return value.replace(/\s*\+\s*ДЗ\s*$/u, "").trim();
}

/** Base topics a free title names (exact title, §, quoted work, strong word overlap). */
export function titleTopicMatches(title: string, topics: readonly AheadBaseTopic[]): string[] {
  if (title.trim().length < 3) return [];
  const entry = { topicId: null, source: { topic: title, text: "" } } as unknown as SchoolEntry;
  return schoolTopicMatches(entry, topics);
}

const titleKey = (title: string) => title.toLocaleLowerCase("uk").replace(/[’'ʼ`]/g, "").replace(/^\s*§+\s*\d+(?:\s*[–—-]\s*\d+)?[.,]?/u, " ").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s*адаптована тренувальна версія$/u, "").trim();

/** The textbook's own topics that come after the last one our base already covers (base lessons end
 * mid-book, e.g. maths part 2), in book order. Conservative: nothing before the last covered topic. */
export function textbookTail(base: readonly AheadBaseTopic[], book: readonly (AheadBaseTopic & { book: string; order: number })[]): AheadBaseTopic[] {
  const ordered = [...book].sort((a, b) => a.book.localeCompare(b.book, "uk", { numeric: true }) || a.order - b.order);
  const covered = new Set(base.map(topic => titleKey(topic.title)));
  let last = -1;
  ordered.forEach((topic, index) => { if (covered.has(titleKey(topic.title))) last = index; });
  if (last < 0 && base.length) return [...base];
  const seen = new Set(covered);
  const tail = ordered.slice(last + 1).filter(topic => { const key = titleKey(topic.title); if (!key || seen.has(key)) return false; seen.add(key); return true; })
    .map(({ id, title, pageFrom, pageTo, materialId }) => ({ id, title, pageFrom, pageTo, href: null, ...(materialId ? { materialId } : {}) }));
  return [...base, ...tail];
}

/** Works per base topic: explicit topic links first, the title otherwise. */
export function worksByTopic(works: readonly PreparedWork[], topics: readonly AheadBaseTopic[]) {
  const known = new Set(topics.map(topic => topic.id));
  const result = new Map<string, PreparedWork[]>();
  for (const work of works) {
    const linked = work.topicIds.filter(id => known.has(id));
    const ids = linked.length || work.pinned ? linked : titleTopicMatches(work.title, topics);
    for (const id of ids) result.set(id, [...(result.get(id) ?? []), work]);
  }
  return new Map([...result].map(([id, list]) => [id, bestWork(list)!] as const));
}

/** The last date each base topic was a school lesson (or its homework), from the diary. */
export function schoolTopicDates(entries: readonly SchoolEntryView[], topics: readonly AheadBaseTopic[], today: string) {
  const dates = new Map<string, string>();
  for (const { entry } of entries) {
    const date = entry.source.kind === "lesson" ? entry.source.lessonDate : entry.source.dueDate ?? entry.source.lessonDate;
    if (entry.source.cancelled || !date || date > today) continue;
    const ids = entry.topicId ? [entry.topicId] : entry.source.topic.trim() || entry.source.text.trim() ? schoolTopicMatches(entry, topics) : [];
    for (const id of ids) if (!dates.has(id) || dates.get(id)! < date) dates.set(id, date);
  }
  return dates;
}

export interface AheadTopic extends AheadBaseTopic { work: PreparedWork | null; school: string | null }
export interface AheadPlan {
  topics: AheadTopic[];
  /** Index of the first topic after the last prepared or last school topic. */
  next: number;
  lastPrepared: AheadTopic | null;
  lastSchool: AheadTopic | null;
}

/** The textbook plan of a subject with what is prepared and what school has reached. */
export function aheadPlan(topics: readonly AheadBaseTopic[], works: ReadonlyMap<string, PreparedWork>, school: ReadonlyMap<string, string>): AheadPlan {
  const list: AheadTopic[] = topics.map(topic => ({ ...topic, work: works.get(topic.id) ?? null, school: school.get(topic.id) ?? null }));
  const lastIndex = (test: (topic: AheadTopic) => boolean) => { for (let index = list.length - 1; index >= 0; index--) if (test(list[index]!)) return index; return -1; };
  const prepared = lastIndex(topic => !!topic.work && topic.work.state !== "stuck");
  // The latest school date is where the class is now (topics may be taken out of textbook order).
  let schoolIndex = -1;
  for (const [index, topic] of list.entries()) if (topic.school && (schoolIndex < 0 || topic.school > list[schoolIndex]!.school! || (topic.school === list[schoolIndex]!.school && index > schoolIndex))) schoolIndex = index;
  return { topics: list, next: Math.max(prepared, schoolIndex) + 1, lastPrepared: prepared >= 0 ? list[prepared]! : null, lastSchool: schoolIndex >= 0 ? list[schoolIndex]! : null };
}

/** A test or self-check page of the textbook, not a new topic: never picked by the quick buttons. */
export function isCheckTopic(title: string) { return /самостійн\S* робот|перевірки знань|контрольн\S* робот|діагностичн/iu.test(title); }

/** Topics to offer: the next ones without a lesson, in textbook order, without test pages. */
export function aheadSuggestions(plan: AheadPlan, count: number) {
  return plan.topics.slice(plan.next).filter(topic => (!topic.work || topic.work.state === "stuck") && !isCheckTopic(topic.title)).slice(0, count);
}

/** One Studio request preparing a textbook topic ahead of school: an extended lesson on our base lesson
 * (or a new one when the topic has no base lesson), as a narrated presentation by default. */
export function aheadRequest(topic: AheadBaseTopic, subject: { id: string; name: string }, options: { wish: string; budgetUsd: number; grade: number; extend: boolean; previous: string | null; following: string | null }) {
  const extend = options.extend;
  // D-269: only this topic's pages are read. The whole textbook took 13 paid calls ($1.17) before the lesson even began.
  const pages = !extend && topic.materialId && topic.pageFrom ? { materialId: topic.materialId, pageFrom: topic.pageFrom, pageTo: Math.max(topic.pageFrom, topic.pageTo ?? topic.pageFrom) } : { materialId: null, pageFrom: null, pageTo: null };
  const parts = [
    `Підготуй ${extend ? "розширений " : "новий "}урок наперед до теми підручника «${topic.title}» з предмета «${subject.name}».`,
    ...(options.previous ? [`Попередня тема за підручником — «${options.previous}»: на неї можна коротко спертися на початку.`] : []),
    ...(options.following ? [`Наступна тема — «${options.following}»: не забігай у неї наперед.`] : []),
    ...(extend ? ["Візьми за основу наш готовий урок цієї теми й зроби його глибшим і повнішим: більше пояснень, прикладів і практики, нічого важливого з нього не втрачай."]
      : topic.pageFrom ? [`У нашій базі уроку цієї теми ще немає: візьми її з підручника предмета (сторінки ${topic.pageFrom}${topic.pageTo && topic.pageTo !== topic.pageFrom ? `–${topic.pageTo}` : ""}).`] : []),
    "Це повноцінний урок, який розкриває тему повністю (тривалість визначає тема, орієнтир 15–20 хвилин), як у професійного вчителя: мета, пояснення від простого до складного, кілька розібраних прикладів, типові помилки, практика з поступовим ускладненням і підсумок. Не скорочуй матеріал до кількох тез і не розводь водою.",
    "Опирайся насамперед на підручник і матеріали предмета, за якими вчиться дитина; доповнюй лише перевіреними фактами.",
  ];
  const wish = options.wish.trim();
  if (wish) parts.push(`Побажання тата:\n${wish}`);
  return {
    mode: extend ? "extension" as const : "course" as const,
    targetLanguage: /англій/iu.test(subject.name) ? "en" as const : /німець/iu.test(subject.name) ? "de" as const : null,
    title: `${subject.name}: ${topic.title}`.slice(0, 200), idea: parts.join("\n\n").slice(0, 20000), sourceText: "",
    subjectId: subject.id, topicId: extend ? topic.id : null, ...pages,
    age: 12, grade: options.grade, lessonCount: 1, minutes: SCHOOL_PREP_MINUTES, budgetUsd: options.budgetUsd, narratedDeck: false, output: "presentation" as const,
  };
}
