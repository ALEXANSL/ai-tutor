import "server-only";
import { studioRequestSchema, type StudioProject, type StudioRequest } from "@/lib/studio";
import { getDeck, updateDeck } from "@/server/decks/store";
import { scheduleDeck, studioDeckId } from "@/server/decks/lesson-deck";
import { COURSE_MEDIA_MAX, courseMediaDraftSchema, courseMediaPrefix } from "@/lib/course-media";
import { forFamily } from "@/server/db/family-scope";
import { z } from "zod";
import { createHash } from "node:crypto";
import { loadDeckBackup, removeDeckBackup, stoppedDeckPatch } from "@/server/decks/backup";
import { readStudioProject, saveStudioProject } from "./store";
import { pauseStudio, resumeStudio } from "./workflow";
import { studioDeckCourse } from "./decks";
import { isElevenLabsVoiceId, listElevenLabsVoices } from "@/server/ai/providers/elevenlabs";
import { defaultNarrationVoice } from "@/server/voice-settings";
import { voiceLabel } from "@/lib/elevenlabs-voice";
import { courseModuleTitle } from "@/lib/narrated-deck";

/**
 * D-217 (Alex 2026-12-18: «ШІ передав курс в підготовку презентації і спинити я цей процес не можу»):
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
    failed: count(deck => deck.state === "error" && !stoppedByParent(deck)), notStarted: decks.filter(deck => !deck).length, media: (await readMediaDraft(family, projectId)) ?? project.request.media ?? [],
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
  for (const [index, id] of moduleIds(family, projectId, project).entries()) {
    const deck = await getDeck(family, id);
    if (!deck || !stoppedByParent(deck)) continue;
    const course = studioDeckCourse(project, index);
    const fresh = media && deck.generated && !deck.generated.plan ? { generated: { ...deck.generated, course } } : {};
    // D-226: modules queued before the numbering rule get «Модуль N.» when they continue.
    const title = course?.module ? { title: courseModuleTitle(deck.title, course.module, course.language) } : {};
    await updateDeck(family, id, deck, { ...fresh, ...title, state: "processing", error: "", parentStopped: undefined, autoRecovery: undefined, retry: null });
    await scheduleDeck(family, id);
  }
  if (project.state === "paused") await resumeStudio(family, projectId, project.revision, "retry");
}

const MEDIA_PREVIEW_TTL_S = 60 * 60;
const MEDIA_DRAFT = "studio.course_media";
const draftMediaSchema = z.array(courseMediaDraftSchema).max(COURSE_MEDIA_MAX);
type DraftMedia = z.infer<typeof draftMediaSchema>;

/** Its own row next to the project: saving a caption never changes the project revision a plan approval checks. */
function mediaDraftId(family: string, projectId: string) {
  const bytes = createHash("sha256").update(`${MEDIA_DRAFT}:${family}:${projectId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 15) | 80; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
async function readMediaDraft(family: string, projectId: string): Promise<DraftMedia | undefined> {
  const { data, error } = await forFamily(family).select("jobs", "payload").eq("id", mediaDraftId(family, projectId)).eq("type", MEDIA_DRAFT).maybeSingle<{ payload: { projectId?: string; media?: unknown } }>();
  if (error || data?.payload?.projectId !== projectId) return undefined;
  const parsed = draftMediaSchema.safeParse(data.payload.media);
  return parsed.success ? parsed.data.filter(item => item.path.startsWith(courseMediaPrefix(family))) : undefined;
}

/**
 * D-218 (Alex 2026-12-18: «як я їх маю побачити?»): the course screenshots and their captions are saved
 * as soon as they are added or edited, so they survive a reload and show on any device with thumbnails.
 */
export async function courseMediaDraft(family: string, projectId: string): Promise<{ media: DraftMedia; previews: Record<string, string> }> {
  const project = await readStudioProject(family, projectId);
  if (!project) throw new Error("Курс не знайдено.");
  const media = (await readMediaDraft(family, projectId)) ?? project.request.media ?? [];
  const previews: Record<string, string> = {};
  if (media.length) {
    const { data } = await forFamily(family).client.storage.from("course_assets").createSignedUrls(media.map(item => item.path), MEDIA_PREVIEW_TTL_S);
    for (const entry of data ?? []) if (entry.path && entry.signedUrl) previews[entry.path] = entry.signedUrl;
  }
  return { media, previews };
}

export async function saveCourseMediaDraft(family: string, projectId: string, raw: unknown) {
  const media = draftMediaSchema.parse(raw);
  if (media.some(item => !item.path.startsWith(courseMediaPrefix(family)))) throw new Error("Скріншот не знайдено серед твоїх завантажень.");
  const project = await readStudioProject(family, projectId);
  if (!project || project.request.output !== "presentation") throw new Error("Свої скріншоти потрапляють лише в озвучені презентації.");
  const { error } = await forFamily(family).upsert("jobs", { id: mediaDraftId(family, projectId), type: MEDIA_DRAFT, status: "done", payload: { projectId, media, savedAt: new Date().toISOString() } }, "id");
  if (error) throw new Error("Не вдалося зберегти скріншоти.");
}

/**
 * D-220 (Alex 2026-12-18: «давай мій візьмемо»): a course has its own narration voice, e.g. the
 * author's cloned voice, without changing the family default the child's lessons use.
 */
export async function courseVoice(family: string, projectId: string) {
  const project = await courseProject(family, projectId);
  const [voices, fallback] = await Promise.all([listElevenLabsVoices().catch(() => []), defaultNarrationVoice(family).catch(() => undefined)]);
  return { voiceId: project.request.voiceId ?? fallback ?? "", voices: voices.map(v => ({ id: v.id, label: voiceLabel(v) })) };
}
export async function setCourseVoice(family: string, projectId: string, voiceId: string) {
  if (!isElevenLabsVoiceId(voiceId)) throw new Error("Невідомий голос.");
  const project = await courseProject(family, projectId);
  await saveStudioProject(family, projectId, project, { request: studioRequestSchema.parse({ ...project.request, voiceId }) });
  // Modules not voiced yet take the new voice; a voiced one keeps its sound until «Переозвучити».
  for (const id of moduleIds(family, projectId, project)) {
    const deck = await getDeck(family, id);
    if (deck && !deck.voice && deck.voiceId !== voiceId) await updateDeck(family, id, deck, { voiceId }).catch(() => undefined);
  }
}
