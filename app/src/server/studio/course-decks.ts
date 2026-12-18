import "server-only";
import { studioRequestSchema, type StudioProject, type StudioRequest } from "@/lib/studio";
import { getDeck, updateDeck } from "@/server/decks/store";
import { scheduleDeck, studioDeckId } from "@/server/decks/lesson-deck";
import { courseMediaPrefix } from "@/lib/course-media";
import { loadDeckBackup, removeDeckBackup, stoppedDeckPatch } from "@/server/decks/backup";
import { readStudioProject, saveStudioProject } from "./store";
import { pauseStudio, resumeStudio } from "./workflow";
import { studioDeckCourse } from "./decks";

/**
 * D-216 (Alex 2026-12-18: «ШІ передав курс в підготовку презентації і спинити я цей процес не можу»):
 * the whole course of presentation modules can be stopped, given screenshots and continued.
 */
export interface CourseModules { total: number; working: number; stopped: number; ready: number; failed: number; notStarted: number; media: NonNullable<StudioRequest["media"]> }

const stoppedByParent = (deck: { state: string; parentStopped?: boolean; error?: string }) =>
  deck.state === "error" && (deck.parentStopped === true || /^Підготовку зупинено/u.test(deck.error ?? ""));

async function courseProject(family: string, projectId: string) {
  const project = await readStudioProject(family, projectId);
  if (!project?.plan || project.request.output !== "presentation" || !studioDeckCourse(project)) throw new Error("Це не курс із презентацій.");
  return project;
}
const moduleIds = (family: string, projectId: string, project: StudioProject) => project.plan!.lessons.map((_, index) => studioDeckId(family, projectId, index));

export async function courseModules(family: string, projectId: string): Promise<CourseModules> {
  const project = await courseProject(family, projectId);
  const decks = await Promise.all(moduleIds(family, projectId, project).map(id => getDeck(family, id)));
  const count = (test: (deck: NonNullable<typeof decks[number]>) => boolean) => decks.filter(deck => deck && test(deck)).length;
  return {
    total: decks.length, working: count(deck => deck.state === "processing"), stopped: count(stoppedByParent), ready: count(deck => deck.state === "ready"),
    failed: count(deck => deck.state === "error" && !stoppedByParent(deck)), notStarted: decks.filter(deck => !deck).length, media: project.request.media ?? [],
  };
}

/** Stops every module still being prepared, and the hand-over of modules not yet queued. Ready modules stay. */
export async function stopCourseModules(family: string, projectId: string) {
  const project = await courseProject(family, projectId);
  if (["planning", "generating"].includes(project.state)) await pauseStudio(family, projectId, project.revision);
  for (const id of moduleIds(family, projectId, project)) {
    const deck = await getDeck(family, id);
    if (deck?.state !== "processing") continue;
    const backup = deck.generated ? await loadDeckBackup(family, id) : undefined;
    const patch = stoppedDeckPatch(deck, backup);
    await updateDeck(family, id, deck, patch);
    if (backup) await removeDeckBackup(family, id);
    if (patch.state === "processing") await scheduleDeck(family, id);
  }
}

/**
 * Continues the stopped modules. New screenshots go to the course and to every stopped module whose
 * script is not written yet (a module already scripted keeps its own; it can be remade with them later).
 */
export async function continueCourseModules(family: string, projectId: string, media?: NonNullable<StudioRequest["media"]>) {
  if (media?.some(item => !item.path.startsWith(courseMediaPrefix(family)))) throw new Error("Скріншот не знайдено серед твоїх завантажень.");
  let project = await courseProject(family, projectId);
  if (media) {
    const request = studioRequestSchema.parse({ ...project.request, media: media.length ? media : undefined });
    project = await saveStudioProject(family, projectId, project, { request });
  }
  // The English version is its own course: its modules get the same screenshots (captions may stay Ukrainian).
  const english = media && project.languageVersions?.en ? await readStudioProject(family, project.languageVersions.en) : null;
  if (english && media) await saveStudioProject(family, project.languageVersions!.en!, english, { request: studioRequestSchema.parse({ ...english.request, media: media.length ? media : undefined }) }).catch(() => undefined);
  const course = studioDeckCourse(project);
  for (const id of moduleIds(family, projectId, project)) {
    const deck = await getDeck(family, id);
    if (!deck || !stoppedByParent(deck)) continue;
    const fresh = media && deck.generated && !deck.generated.plan ? { generated: { ...deck.generated, course } } : {};
    await updateDeck(family, id, deck, { ...fresh, state: "processing", error: "", parentStopped: undefined, autoRecovery: undefined, retry: null });
    await scheduleDeck(family, id);
  }
  if (project.state === "paused") await resumeStudio(family, projectId, project.revision, "retry");
}
