"use server";
import { courseYouTubeState, queueCourseOnYouTube } from "@/server/youtube/course-publish";
import { studioDiagnosticFromHistory } from "@/server/studio/provider-history";
import { studioParentView } from "@/lib/studio-parent-view";
import { STUDIO_MAX_BUDGET } from "@/lib/studio";
import { COURSE_MEDIA_MAX, courseMediaSchema } from "@/lib/course-media";
import { continueCourseModules, courseMediaDraft, courseModules, courseVoice, saveCourseMediaDraft, setCourseVoice, stopCourseModules } from "@/server/studio/course-decks";
import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireParentAccess, requireChild } from "@/server/auth/guards";
import { studioPlanSchema, studioRequestSchema, studioLessonSchema, studioCanAutoResumeReview, studioActive, studioPlanNeedsApproval, studioPublicationVisible, type StudioActivity } from "@/lib/studio";
import { readStudioProject, saveStudioProject, STUDIO_STEP } from "@/server/studio/store";
import { resumeLegacyStudioReview, validateStudioLesson, scheduleStudio, pauseStudio, resumeStudio, startStudio } from "@/server/studio/workflow";
import { activateStudioPublication } from "@/server/studio/publish";
import { kickStudio } from "@/server/studio/wake";
import { addPlanNote, readPlanNotes, removePlanNotes } from "@/server/studio/plan-notes";
import { forFamily } from "@/server/db/family-scope";
import { studioLinksForPath } from "@/server/studio/links";
const idSchema = z.string().uuid();
function message(error: unknown) { unstable_rethrow(error); return error instanceof z.ZodError ? (error.issues.find(issue => issue.code === "custom")?.message ?? "Перевір заповнення полів і діапазон сторінок.") : error instanceof Error && !/secret|token|api_key|fetch|supabase|postgres|JSON|STUDIO-/i.test(error.message) && error.message.length < 400 ? error.message : "Не вдалося виконати дію. Чернетку збережено; онови сторінку перед повтором."; }
export async function createStudioAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try { const parsed = z.object({ requestId: idSchema, request: studioRequestSchema }).strict().parse(raw); if (parsed.request.mode === "revision") throw new Error("Для переробки скористайся кнопкою в каталозі предмета."); const id = await startStudio(familyId, parsed.request, parsed.requestId); kickStudio(familyId, id); revalidatePath("/parent/studio"); return { status: "ok" as const, id }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
/** One durable replacement project per original topic. Repeated submissions are idempotent. */
export async function reviseImportedLessonAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try {
    const value = z.object({ requestId: idSchema, subjectId: idSchema, topicId: idSchema, instructions: z.string().trim().min(10).max(3000), budgetUsd: z.number().min(0.5).max(STUDIO_MAX_BUDGET), age: z.number().int().min(7).max(18), grade: z.number().int().min(1).max(12) }).strict().parse(raw);
    const bytes = createHash("sha256").update(`studio-revision:${familyId}:${value.subjectId}:${value.topicId}`).digest().subarray(0, 16); bytes[6] = (bytes[6]! & 15) | 80; bytes[8] = (bytes[8]! & 63) | 128;
    const hex = bytes.toString("hex"); const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    const { getSubjectDetail } = await import("@/server/subjects/queries");
    const { importedLessonHref } = await import("@/lib/imported-lesson-link");
    const subject = await getSubjectDetail(familyId, value.subjectId); const topic = subject?.topics.find(item => item.id === value.topicId);
    if (!subject || !topic || !importedLessonHref(topic)) throw new Error("Урок не належить цьому предмету або недоступний.");
    const existing = await readStudioProject(familyId, id);
    if (existing) {
      if (existing.request.mode !== "revision" || existing.request.subjectId !== value.subjectId || existing.request.topicId !== value.topicId) throw new Error("Для цього уроку знайдено несумісну чернетку. Відкрий Майстерню.");
      if (existing.revisionRequestId !== value.requestId && ["published", "withdrawn", "ready", "needs_changes"].includes(existing.state)) {
        await resumeStudio(familyId, id, existing.revision, "revise", undefined, value.instructions, value.budgetUsd, 0, value.requestId, { age: value.age, grade: value.grade }); kickStudio(familyId, id);
      }
    } else {
      const targetLanguage = /англій/iu.test(subject.name) ? "en" : /німець/iu.test(subject.name) ? "de" : null;
      await startStudio(familyId, { mode: "revision", targetLanguage, title: topic.title, idea: value.instructions, age: value.age, grade: value.grade, lessonCount: 1, minutes: 12, budgetUsd: value.budgetUsd, subjectId: value.subjectId, topicId: value.topicId, materialId: null, pageFrom: null, pageTo: null, sourceText: "" }, id, value.requestId); kickStudio(familyId, id);
    }
    revalidatePath("/parent/studio"); return { status: "ok" as const, id, message: existing && (existing.revisionRequestId === value.requestId || !["published", "withdrawn", "ready", "needs_changes"].includes(existing.state)) ? "Уже є чернетка цього уроку. Відкрий її, щоб продовжити; нове завдання не запускалося." : "Запит збережено. Підготовку й публікацію контролюй у Майстерні." };
  } catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function pollStudioAction(rawId: string, rawLessonIndex?: number) {
  const { familyId } = await requireParentAccess(); const id = idSchema.parse(rawId);
  let project = await readStudioProject(familyId, id);
  if (!project) return { status: "error" as const, message: "Чернетку не знайдено." };
  if (studioCanAutoResumeReview(project)) project = await resumeLegacyStudioReview(familyId, id) ?? project;
  let activity: StudioActivity = { queue: "none", checkedAt: new Date().toISOString() };
  if (studioActive(project.state)) {
    const job = await forFamily(familyId).select("jobs", "status,locked_until,created_at,run_after").eq("type", STUDIO_STEP).eq("payload->>projectId", id).eq("payload->>token", project.token).order("created_at", { ascending: false }).limit(1).maybeSingle<{ status: string; locked_until: string | null; created_at: string; run_after?: string | null }>();
    activity = { queue: job.error ? "unavailable" : job.data?.status === "queued" ? "queued" : job.data?.status === "running" ? "running" : job.data?.status === "done" ? "finished" : job.data?.status === "failed" ? "interrupted" : "none", checkedAt: new Date().toISOString(), providerObservation: project.pendingModelCall?.background?.observation, backgroundStartedAt: project.pendingModelCall?.background?.started, runAfter: job.data?.run_after };
    if (!job.error && (job.data?.status === "failed" || (job.data?.status === "running" && job.data.locked_until && Date.parse(job.data.locked_until) + 30000 < Date.now()) || (!job.data && Date.now() - Date.parse(project.createdAt) > 120000))) {
      if (project.pendingModelCall?.background && project.phase === "author") {
        const token = randomUUID();
        project = await saveStudioProject(familyId, id, project, { token });
        await scheduleStudio(familyId, id, token);
        kickStudio(familyId, id);
      } else {
        project = await saveStudioProject(familyId, id, project, { state: "failed", error: "STUDIO-INTERRUPTED: фоновий етап перервано. Готові частини збережено; можна повторити. Резерв невизначеного виклику не списано повторно." });
      }
    } else if (job.data?.status === "queued") kickStudio(familyId, id);
  }
  return { status: "ok" as const, project: studioParentView(await studioDiagnosticFromHistory(familyId, id, project), rawLessonIndex === undefined ? undefined : z.number().int().safe().min(0).parse(rawLessonIndex)), activity };
}
const commandSchema = z.object({ id: idSchema, revision: z.number().int().nonnegative(), command: z.enum(["approve", "revise_plan", "retry", "revise", "publish", "review", "regenerate", "restart"]), plan: studioPlanSchema.optional(), feedback: z.string().max(3000).optional(), budgetUsd: z.number().min(0.5).max(STUDIO_MAX_BUDGET).optional(), lessonIndex: z.number().int().safe().min(0).optional(), media: z.array(courseMediaSchema).max(COURSE_MEDIA_MAX).optional() }).strict();
export async function commandStudioAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try { const input = commandSchema.parse(raw); await resumeStudio(familyId, input.id, input.revision, input.command, input.plan, input.feedback, input.budgetUsd, input.lessonIndex, undefined, undefined, input.media); kickStudio(familyId, input.id); revalidatePath("/parent/studio"); return { status: "ok" as const }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
/** D-264: a remark written while the agents are still busy with the course plan; they take it at the next step. */
export async function addPlanNoteAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try {
    const { id, text } = z.object({ id: idSchema, text: z.string().trim().min(3, "Напиши зауваження.").max(3000) }).strict().parse(raw);
    const inPlan = (project: Awaited<ReturnType<typeof readStudioProject>>) => !!project && studioPlanNeedsApproval(project.request) && (project.state === "plan_ready" || (["resolve", "assess", "analyze", "outline", "plan"].includes(project.phase) && ["planning", "paused", "failed"].includes(project.state)));
    if (!inPlan(await readStudioProject(familyId, id))) throw new Error("План уже погоджено. Зауваження до модуля пиши біля самого модуля.");
    await addPlanNote(familyId, id, text);
    // The plan may have become ready in the meantime: then the team is started again with this remark.
    const now = await readStudioProject(familyId, id);
    if (now?.state === "plan_ready") {
      const waiting = await readPlanNotes(familyId, id);
      if (waiting.length) {
        await resumeStudio(familyId, id, now.revision, "revise_plan", undefined, waiting.map(note => note.text).join("\n"));
        await removePlanNotes(familyId, waiting);
        kickStudio(familyId, id);
      }
    }
    return { status: "ok" as const };
  } catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function pauseStudioAction(rawId: string, revision: number) {
  const { familyId } = await requireParentAccess();
  try { await pauseStudio(familyId, idSchema.parse(rawId), z.number().int().nonnegative().parse(revision)); return { status: "ok" as const }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function setStudioAccessAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try {
    const value = z.object({ id: idSchema, revision: z.number().int().min(0), enabled: z.boolean() }).strict().parse(raw);
    const project = await readStudioProject(familyId, value.id);
    if (!project?.publication || project.revision !== value.revision || studioActive(project.state)) throw new Error("Онови проєкт. Доступ можна змінити після завершення поточного етапу.");
    if (project.state === "failed" && project.phase === "publish") throw new Error("Спочатку заверши незавершене збереження публікації.");
    if (value.enabled) await activateStudioPublication(familyId, project.publication, !project.request.subjectId);
    else {
      const hidden = await forFamily(familyId).update("literature_v3_lessons", { status: "needs_review" }).eq("package_id", project.publication.packageId);
      if (hidden.error) throw new Error("Не вдалося вимкнути доступ. Повтори після оновлення.");
      if (!project.request.subjectId) {
        const subject = await forFamily(familyId).update("subjects", { active: false }).eq("id", project.publication.subjectId);
        if (subject.error) throw new Error("Уроки вимкнено, але статус курсу потрібно оновити повторно.");
      }
    }
    const finished = ["published", "withdrawn"].includes(project.state) && !project.publicationRevision;
    await saveStudioProject(familyId, value.id, project, { childAccess: value.enabled ? "enabled" : "disabled", ...(finished ? { state: value.enabled ? "published" : "withdrawn" } : {}) });
    revalidatePath("/parent/studio"); revalidatePath("/subject", "layout"); revalidatePath("/today"); return { status: "ok" as const };
  } catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function withdrawStudioAction(rawId: string, revision: number) { return setStudioAccessAction({ id: rawId, revision, enabled: false }); }
export async function saveStudioLessonAction(raw: unknown) {
  const { familyId } = await requireParentAccess();
  try {
    const value = z.object({ id: idSchema, revision: z.number().int().min(0), lessonIndex: z.number().int().safe().min(0), lesson: studioLessonSchema, budgetUsd: z.number().min(0.5).max(STUDIO_MAX_BUDGET) }).strict().parse(raw);
    const project = await readStudioProject(familyId, value.id);
    if (!project || project.revision !== value.revision || !["ready", "needs_changes", "published", "withdrawn"].includes(project.state) || !project.units[value.lessonIndex]) throw new Error("Онови матеріал перед редагуванням.");
    const lesson = validateStudioLesson(project, value.lesson, project.units[value.lessonIndex]?.sourceContext?.ids); const units = [...project.units]; units[value.lessonIndex] = { ...units[value.lessonIndex]!, content: lesson, review: null, lastReviewFingerprint: null };
    const token = randomUUID();
    const next = await saveStudioProject(familyId, value.id, project, { units, reviewAutomationStopped: false, reviewRepairAttempted: false, repairAdvice: "", revisionInstructions: "Збережено ручні виправлення; не скасовуй їх без обґрунтованої причини.", state: "generating", phase: "review", cursor: value.lessonIndex, token, activeCall: false, error: null, request: { ...project.request, budgetUsd: value.budgetUsd }, publicationRevision: !!project.publication, childAccess: studioPublicationVisible(project) ? "enabled" : "disabled", feedback: "Збережено ручні виправлення. Рецензуй поточний candidate, перевір факти й відповідність схем. Старі зауваження не є доказом помилки.", editorNotes: [...(project.editorNotes ?? []), { at: new Date().toISOString(), lessonIndex: value.lessonIndex, text: "Збережено ручні виправлення тексту й озвучення; запущено перевірку рецензента." }].slice(-30) });
    try { await scheduleStudio(familyId, value.id, token); kickStudio(familyId, value.id); }
    catch { await saveStudioProject(familyId, value.id, next, { state: "failed", error: "Правки збережено, але черга недоступна. Повтори етап рецензії." }); }
    revalidatePath("/parent/studio"); return { status: "ok" as const };
  } catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function studioLessonLinksAction(pathname: string) {
  const { ctx } = await requireChild();
  try { return await studioLinksForPath(ctx.familyId, pathname.slice(0, 200)); }
  catch { return { back: null, links: [] }; }
}
/** Small standalone lesson files; full textbooks use the existing library uploader. No paid model call. */
export async function extractStudioFileAction(form: FormData) {
  await requireParentAccess();
  try {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > 3 * 1024 * 1024) throw new Error("Обери TXT, MD або текстовий PDF до 3 МБ. Велику книгу додай через «Мої книги»." );
    const extension = file.name.split(".").at(-1)?.toLowerCase(); let text: string;
    if (extension === "txt" || extension === "md") text = await file.text();
    else if (extension === "pdf") {
      const { getDocumentProxy, extractText } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
      try { if (pdf.numPages > 80) throw new Error("Для PDF понад 80 сторінок скористайся бібліотекою й вибором сторінок."); const result = await extractText(pdf, { mergePages: false }); if (result.text.reduce((sum, part) => sum + part.trim().length, 0) < 100) throw new Error("У PDF немає достатнього текстового шару. Скан до трьох сторінок додай у блоці «Фото або скан», велику книгу — через бібліотеку."); text = result.text.map((part, i) => `Сторінка PDF ${i + 1}:\n${part}`).join("\n\n"); }
      finally { await pdf.cleanup(); }
    } else throw new Error("Підтримуються TXT, MD і PDF. EPUB можна вибрати з бібліотеки." );
    text = text.replace(/\u0000/g, "").trim();
    if (text.length < 100 || text.length > 40000) throw new Error("Потрібно від 100 до 40 000 символів читабельного тексту. Для скану потрібна обробка книги, для великого тексту — вибір сторінок." );
    return { status: "ok" as const, text };
  } catch (error) { return { status: "error" as const, message: message(error) }; }
}

export async function downloadStoppedLessonAction(rawId: string) {
  const { familyId } = await requireParentAccess();
  const id = idSchema.parse(rawId);
  const project = await readStudioProject(familyId, id);
  const unit = project?.units[project.cursor];
  if (!project || !unit) return { status: "error" as const, message: "У проєкті ще немає збереженої версії уроку." };
  let lesson = unit;
  let recovered = false;
  const pending = project.pendingModelCall;
  if (project.state === "failed" && project.failureDiagnostic?.code === "STUDIO-AI-INCOMPLETE" && pending?.billed && pending.phase === "repair" && pending.cursor === project.cursor) {
    const { readStudioPaidResult } = await import("@/server/studio/paid-result");
    const { recoverRepairForExport } = await import("@/server/studio/repair");
    const receipt = await readStudioPaidResult(familyId,id,pending).catch(() => null);
    const candidate = receipt?.failure?.code === "STUDIO-AI-INCOMPLETE" && recoverRepairForExport(unit,receipt.result);
    if (candidate) {
      try {
        validateStudioLesson(project,candidate.content);
        lesson = candidate;
        recovered = true;
      } catch { /* retain the saved lesson when recovered edits fail validation */ }
    }
  }
  const lines = [lesson.content.title, "Чернетка для батьківського перегляду", ...lesson.content.objectives];
  for (const [index, block] of lesson.content.blocks.entries()) {
    lines.push("", block.title, block.text);
    for (const visual of lesson.visuals.filter(v => v.blockIndex === index)) lines.push(visual.title,...visual.items.map(v => v.label + " — " + v.detail), visual.caption);
  }
  lines.push("", "Перевірка знань");
  lesson.content.questions.forEach((q,i) => lines.push("", (i+1)+". "+q.prompt, ...q.options.map((v,j) => (j+1)+") "+v)));
  lines.push("", "Ключ і пояснення");
  lesson.content.questions.forEach((q,i) => lines.push((i+1)+". "+q.options[q.correctIndex]+" — "+q.explanation));
  return { status:"ok" as const, title:lesson.content.title, text:lines.join("\n"), recovered };
}
/** D-217: stop, inspect and continue the presentation modules of a course. */
export async function courseModulesAction(rawId: string) {
  const { familyId } = await requireParentAccess();
  try { return { status: "ok" as const, modules: await courseModules(familyId, idSchema.parse(rawId)) }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function stopCourseModulesAction(rawId: string) {
  const { familyId } = await requireParentAccess();
  try { await stopCourseModules(familyId, idSchema.parse(rawId)); revalidatePath("/parent/studio"); return { status: "ok" as const }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function continueCourseModulesAction(rawId: string, rawMedia?: unknown) {
  const { familyId } = await requireParentAccess();
  try {
    const media = rawMedia === undefined ? undefined : z.array(courseMediaSchema).max(COURSE_MEDIA_MAX).parse(rawMedia);
    await continueCourseModules(familyId, idSchema.parse(rawId), media); revalidatePath("/parent/studio"); return { status: "ok" as const };
  } catch (error) { return { status: "error" as const, message: message(error) }; }
}
/** D-228: the adult course on the adult courses channel: its state and «Викласти курс на YouTube». */
export async function courseYouTubeAction(rawId: string) {
  const { familyId } = await requireParentAccess();
  try { return { status: "ok" as const, youtube: await courseYouTubeState(familyId, idSchema.parse(rawId)) }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function queueCourseYouTubeAction(rawId: string) {
  const { familyId } = await requireParentAccess();
  try { const waiting = await queueCourseOnYouTube(familyId, idSchema.parse(rawId)); revalidatePath("/parent/studio"); return { status: "ok" as const, waiting }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
/** D-218: course screenshots are saved on every change and shown with thumbnails after a reload. */
export async function courseMediaDraftAction(rawId: string) {
  const { familyId } = await requireParentAccess();
  try { return { status: "ok" as const, ...await courseMediaDraft(familyId, idSchema.parse(rawId)) }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function saveCourseMediaDraftAction(rawId: string, rawMedia: unknown) {
  const { familyId } = await requireParentAccess();
  try { await saveCourseMediaDraft(familyId, idSchema.parse(rawId), rawMedia); return { status: "ok" as const }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
/** D-220: the course's own narration voice (e.g. the author's clone). */
export async function courseVoiceAction(rawId: string) {
  const { familyId } = await requireParentAccess();
  try { return { status: "ok" as const, ...await courseVoice(familyId, idSchema.parse(rawId)) }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
export async function setCourseVoiceAction(rawId: string, rawVoiceId: string) {
  const { familyId } = await requireParentAccess();
  try { await setCourseVoice(familyId, idSchema.parse(rawId), z.string().max(40).parse(rawVoiceId)); return { status: "ok" as const }; }
  catch (error) { return { status: "error" as const, message: message(error) }; }
}
