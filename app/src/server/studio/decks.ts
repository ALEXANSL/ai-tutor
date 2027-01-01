import "server-only";
import { studioCourseSubject } from "./course";
import { isAdultStudio, isEnglishStudio, type StudioSource, type StudioProject } from "@/lib/studio";
import { courseModuleTitle, type DeckCourse } from "@/lib/narrated-deck";
import { moduleMedia } from "@/lib/course-media";
import { queueLessonDeck, studioDeckId, studioDeckKey } from "@/server/decks/lesson-deck";
import { getDeck } from "@/server/decks/store";

type Publication = NonNullable<StudioProject["publication"]>;

/** D-134: once the parent publishes a Studio project that asked for narrated
 * presentations, queue one per published lesson. Keys are per project and
 * lesson position, so republishing never prepares (or pays for) them again.
 * Best effort: a queue failure must not undo the lesson publication. */
export async function queueStudioDecks(family: string, projectId: string, project: StudioProject, publication: Publication) {
  if (!project.request.narratedDeck || project.request.output) return [];
  const queued: string[] = [];
  for (const [index, lesson] of publication.lessons.entries()) {
    const topicId = project.request.mode === "revision" && project.request.topicId ? project.request.topicId : lesson.topicId;
    try {
      queued.push(await queueLessonDeck(family, {
        key: studioDeckKey(family, projectId, index), subjectId: publication.subjectId, topicId,
        title: lesson.title, href: `/literature-v3/${lesson.id}`, wishes: studioDeckWishes(project),
      }));
    } catch (error) { console.error("studio deck queue failed", projectId, index, error instanceof Error ? error.message : error); }
  }
  return queued;
}

/** D-269 (Alex 2027-01-01: «Ціль урок від 10 хвилин, ідеально 15-20, як повноцінна теоретична частина справжнього
 * живого уроку… не повинно бути води»): the topic decides how long the lesson is, this is only the aim. 20 and less were the form's defaults, so they mean «as the topic needs». */
const SCHOOL_AIM = "Тривалість уроку визначає тема: розкрий її повністю, конкретно й доступно, без повторів і води. Орієнтир: 15–20 хвилин, не менше 10, як теоретична частина справжнього живого уроку.";
export const schoolLength = (minutes: number) => minutes <= 20 ? SCHOOL_AIM : `Тривалість уроку визначає тема: розкрий її повністю, без води. Орієнтир тата: близько ${minutes} хвилин.`;
/** Alex 2026-12-29: adult modules are not shortened to 20 minutes; a shorter length the parent chose still holds. */
export const adultLength = (minutes: number) => minutes < 20 ? `Тривалість модуля: до ${minutes} хвилин.` : `Тривалість модуля: 20–28 хвилин. Зміст плану не скорочуй.`;
/** The parent's request (topic, homework, wishes) guides the presentation too. */
const studioDeckWishes = (project: StudioProject) => project.request.idea.slice(0, 2000);

/** D-144: an autonomous project prepares its presentations as soon as its lessons
 * are ready, so a queue launched in the evening has lesson and presentation by
 * morning. The same key is used on publication, so nothing is paid twice; the
 * child still sees a presentation only after the parent publishes it. */
export async function queueStudioDraftDecks(family: string, projectId: string, project: StudioProject) {
  if (!project.request.narratedDeck || project.request.output || !project.autonomous || !project.request.subjectId || project.request.mode === "revision") return [];
  const queued: string[] = [];
  for (const [index, unit] of project.units.entries()) {
    if (unit.review?.verdict !== "pass") continue;
    try {
      queued.push(await queueLessonDeck(family, {
        key: studioDeckKey(family, projectId, index), subjectId: project.request.subjectId, topicId: null,
        title: unit.content.title, href: `/studio/${projectId}/${index}`, wishes: studioDeckWishes(project),
      }));
    } catch (error) { console.error("studio draft deck queue failed", projectId, index, error instanceof Error ? error.message : error); }
  }
  return queued;
}

export const studioDeckStateLabel = (deck: { state: string; published: boolean }) =>
  deck.published ? "Опубліковано" : deck.state === "ready" ? "Готово до перегляду" : deck.state === "error" ? "Потрібна увага" : "Готується";

/** Presentations queued for this project, in lesson order (missing ones skipped). */
export async function studioProjectDecks(family: string, projectId: string, project: StudioProject) {
  if (!project.request.narratedDeck && project.request.output !== "presentation") return [];
  const count = project.request.output === "presentation" ? project.plan?.lessons.length ?? 0 : project.publication?.lessons.length ?? project.units.length;
  const decks = await Promise.all(Array.from({ length: count }, async (_, index) => {
    const id = studioDeckId(family, projectId, index);
    const deck = await getDeck(family, id).catch(() => undefined);
    return deck ? { id, title: deck.title, label: studioDeckStateLabel(deck) } : null;
  }));
  return decks.filter(item => item !== null);
}

/** Queue from the saved plan and source context, before any text lesson is written. */
export async function queueStudioPresentation(family: string, projectId: string, project: StudioProject, sources: StudioSource[]) {
  const lesson = project.plan?.lessons[project.cursor];
  if (!lesson) throw new Error("Не знайдено тему презентації в плані.");
  const source = [
    lesson.title, lesson.goal, ...(lesson.topics ?? []),
    "Навчальна мета і побажання тата:\n" + project.request.idea,
    ...sources.map(item => `${item.title}\n${item.text}`),
  ].filter(Boolean).join("\n\n").slice(0, 120000);
  const subjectId = project.request.subjectId ?? await studioCourseSubject(family, projectId, project);
  const course = studioDeckCourse(project, project.cursor);
  const adult = course?.audience === "adult";
  return queueLessonDeck(family, {
    key: studioDeckKey(family, projectId, project.cursor), subjectId,
    topicId: project.request.mode === "extension" ? project.request.topicId : null,
    title: course?.module ? courseModuleTitle(lesson.title, course.module, course.language) : lesson.title, href: project.baseHref ?? "", source, standaloneCourse: !project.request.subjectId,
    ...(course ? { course } : {}), ...(project.request.voiceId ? { voiceId: project.request.voiceId } : {}),
    wishes: [
      adult ? `Аудиторія: дорослі слухачі (курс для дорослих). Модуль курсу: ${project.cursor + 1} з ${project.plan!.lessons.length}. ${adultLength(project.request.minutes)}`
        : `Вік: ${project.request.age}. Клас: ${project.request.grade}. ${schoolLength(project.request.minutes)}`,
      course?.language === "en" ? "Мова модуля: англійська. Усе, що на екрані й у голосі, — англійською (англомовна аудиторія)." : "",
      project.request.targetLanguage ? `Мова, яку вивчаємо: ${project.request.targetLanguage}. Пояснюй українською, приклади подавай мовою оригіналу.` : "",
      "Титульний слайд додає застосунок. Починай сценарій зі змістовного вступу.",
      adult ? "Перевірки знань подавай як ситуаційні запитання з варіантами (що зробите в цій ситуації)." : "Перевірки знань подавай як запитання з варіантами; письмові вправи лише за явним побажанням тата.",
      studioDeckWishes(project).slice(0, 1500),
    ].filter(Boolean).join("\n"),
  });
}

/** D-203: a presentation of «Майстерня курсів» is a course module (adult, English, own screenshots). */
export function studioDeckCourse(project: Pick<StudioProject, "request">, moduleIndex?: number): DeckCourse | undefined {
  const request = project.request;
  // D-220: a module gets only its own screenshots («Модуль N. …») and the course-wide ones.
  const media = moduleIndex === undefined ? request.media : moduleMedia(request.media, moduleIndex);
  const adult = isAdultStudio(request);
  if (!adult && !(request.mode === "course" && request.lessonCount > 1)) return undefined;
  return {
    ...(adult ? { audience: "adult" as const } : {}),
    ...(isEnglishStudio(request) ? { language: "en" as const } : {}),
    ...(media?.length ? { media } : {}),
    ...(adult && moduleIndex !== undefined ? { module: moduleIndex + 1 } : {}),
  };
}
