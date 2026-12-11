import { normalizedSchoolSubject } from "./eschool";
import { schoolSubjectCandidates } from "./eschool-subject-match";

/**
 * D-182 (Alex 2026-12-10): «наведи порядок на сторінці дитини». A single lesson made in the
 * Майстерня without a chosen subject used to become its own course, so school lessons showed
 * up under «Курси». Rules:
 * - a lesson about a school subject goes to that subject (found by the subject named in the
 *   request — the diary prep says «з предмета «X»», a typed idea usually names the subject);
 * - a single lesson with no school subject goes to ONE shared course «Цікаві уроки»;
 * - only a real course (more than one lesson) gets a course of its own.
 */
export const SHARED_LESSONS_CODE = "studio_single_lessons";
export const SHARED_LESSONS_TITLE = "Цікаві уроки";
export const STUDIO_COURSE_CODE = /^studio_([a-f0-9]{32})$/;

type Subject = { id: string; name: string };

/** A per-project course code back to the project id (null for the shared course or other codes). */
export function studioProjectIdFromCode(code: string): string | null {
  const hex = STUDIO_COURSE_CODE.exec(code)?.[1];
  return hex ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : null;
}

/** One lesson, not a course: the request asked for one and the plan (if any) has one. */
export function isSingleLesson(project: { request: { lessonCount: number }; plan?: { lessons: unknown[] } | null }) {
  return project.request.lessonCount <= 1 && (project.plan?.lessons.length ?? 1) <= 1;
}

const unique = (list: Subject[]) => (list.length === 1 ? list[0]!.id : null);

/** [subject name, topic words]: only used when no subject is named; a single match only. */
const TOPIC_HINTS: [RegExp, RegExp][] = [
  [/інформат/, / (?:соц\S* мереж|соціальн\S* мереж|інтернет|кібер|парол|програмуван|алгоритм|компютер|scratch|python|браузер|штучн\S* інтелект|цифров\S* безпек)/],
  [/технолог/, / (?:виготовлен|текстильн|виріб|вироб|конструюван|рукоділ)/],
  [/здоров/, / (?:інфекці|гігієн|профілактик|здоровий спосіб|харчуванн|перш\S* допомог)/],
];

/** Words that many subject names share: they only break a tie, never decide alone. */
const GENERIC = new Set(["мова", "мови", "мову", "література", "літератури", "основи", "курс", "та", "і", "й"]);
const stem = (word: string) => word.slice(0, Math.max(4, word.length - 2));

/** How well the text names the subject: every distinctive word (as a stem) must be there; shared words add to the score. */
function nameScore(name: string, text: string): number {
  const words = normalizedSchoolSubject(name).split(" ").filter(word => word.length >= 4);
  const distinct = words.filter(word => !GENERIC.has(word));
  if (!distinct.length || !distinct.every(word => text.includes(` ${stem(word)}`))) return 0;
  return 1 + words.filter(word => GENERIC.has(word) && text.includes(` ${stem(word)}`)).length;
}

/**
 * The school subject a lesson belongs to, or null when it is not clear.
 * 1. «з предмета «X»» (the diary-based prep text) or an explicit subject name;
 * 2. the subject's full name anywhere in the title or idea;
 * 3. every distinctive word of the subject's name (as a stem) in the title or idea.
 * Only a single unambiguous match counts: a wrong subject is worse than «Цікаві уроки».
 */
export function guessSchoolSubject(texts: readonly (string | null | undefined)[], subjects: readonly Subject[]): string | null {
  if (!subjects.length) return null;
  const all = texts.filter((t): t is string => !!t).join("\n");
  const named = /(?:з|із|зі)\s+предмет[ау]?\s+[«"“]([^»"”]{2,60})[»"”]/iu.exec(all)?.[1];
  if (named) {
    const found = unique(schoolSubjectCandidates(named, subjects));
    if (found) return found;
  }
  const text = ` ${normalizedSchoolSubject(all)} `;
  const full = subjects.filter(subject => {
    const name = normalizedSchoolSubject(subject.name);
    return name.length >= 4 && text.includes(` ${name} `);
  });
  if (full.length) return unique(narrowest(full));
  // 4. Topic words of subjects a lesson rarely names (Alex 2026-12-11: «Безпека в соціальних мережах» is informatics).
  const hinted = subjects.filter(subject => TOPIC_HINTS.some(([name, topic]) => name.test(normalizedSchoolSubject(subject.name)) && topic.test(text)));
  const scored = subjects.map(subject => ({ subject, score: nameScore(subject.name, text) })).filter(item => item.score > 0);
  const best = Math.max(0, ...scored.map(item => item.score));
  if (scored.length) return unique(scored.filter(item => item.score === best).map(item => item.subject));
  return unique(hinted);
}

/** «Українська мова» and «Українська література» both contain «українськ»: keep the longest names only. */
function narrowest(list: Subject[]): Subject[] {
  return list.filter(subject => !list.some(other => other !== subject
    && normalizedSchoolSubject(other.name).length > normalizedSchoolSubject(subject.name).length
    && normalizedSchoolSubject(other.name).includes(normalizedSchoolSubject(subject.name))));
}

/** D-182: a video made to promote the channel («Від автора», an overview of new lessons) by its title. */
export const isChannelPromo = (title: string) => /від\s+автора|нові\s+уроки\s+на\s+канал|огляд\s+нових\s+(?:урок|відео)|нові\s+відео\s+на\s+канал/iu.test(title);
