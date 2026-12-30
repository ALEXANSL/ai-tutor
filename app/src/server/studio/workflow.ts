import "server-only";
import { guessSchoolSubject, isSingleLesson } from "@/lib/content-placement";
import { isDeepStrictEqual } from "node:util";
import { readStudioPaidResult, writeStudioPaidResult, type StudioPaidModelResult } from "./paid-result";
import { studioFailureDiagnostic, studioFailureMessage, StudioCapturedOutputError } from "./diagnostics";
import { studioPlanStageSchema, studioSourceStageSchema } from "./stage-schema";
import { parseStructuredOutput } from "@/server/ai/structured-repair";
import { retrieveStudioResponse } from "@/server/ai/providers/openai";
import { estimateCostUsd } from "@/server/ai/policy";
import { recordCall } from "@/server/ai/store";
import { BackgroundResponsePending, AiNotConfiguredError, BudgetBlockedError, ProviderError } from "@/server/ai/types";
import { studioNarrationText, studioModelLesson } from "@/lib/studio-narration";
import { createHash, randomUUID } from "node:crypto";
import { STUDIO_PLAN_BATCH_SIZE, studioPlanBatchSchema, studioDesignSchema, studioLessonSchema, studioAuthorSchema, studioReviewResponseSchema, studioCanAutoResumeReview, studioCanResumeIncompleteRepair, studioActive, studioPublicationVisible, isAdultStudio, studioPlanNeedsApproval, studioRequestSchema, isEnglishStudio, type StudioPlan, type StudioProject, type StudioRequest } from "@/lib/studio";
import { enqueueJob, registerJobHandler, type JobRow } from "@/server/jobs/runner";
import { forFamily } from "@/server/db/family-scope";
import { studioBaseCandidates } from "./base-sources";
import { applyStudioResolution, applyStudioAssessment, studioResolveSchema, studioAssessSchema } from "./source-selection";
import { loadStudioSources } from "./sources";
import { createStudioProject, readStudioProject, saveStudioProject, STUDIO_STEP } from "./store";
import { callStudioModel, studioAlternative, studioModelConfig, studioReservation, StudioNoProviderError, STUDIO_PROVIDER_NAMES, type StudioRole } from "./model";
import { studioAudienceRules, studioSystem } from "./prompts";
import { canMakeEnglishVersion, startEnglishVersion } from "./language-versions";
import { courseMediaPrefix } from "@/lib/course-media";
import { mergeStudioSourceNotes, reusePreparedLessonSources, applyStudioSourceTask, isStudioSourcePhase, prepareStudioLessonSources, studioLessonModelSources, studioPlanSources, studioSourceTask, validateStudioSourcePlan } from "./source-orchestration";
import { studioRepairSchema, applyStudioRepair } from "./repair";
import { saveStudioReviewEvent } from "./review-history";
import { activateStudioPublication, prepareStudioPublication } from "./publish";
import { queueStudioDecks, queueStudioDraftDecks, queueStudioPresentation } from "./decks";
import { PLAN_AUTHOR_RULES, planRevision, reviseByWaitingNotes, runStudioQualityStep } from "./quality";
import { ownerRules, qualitySettings } from "@/server/quality/rules";
import { briefForAuthor, DEFAULT_QUALITY_SETTINGS } from "@/lib/quality";

export const STUDIO_AUTO_REGENERATIONS = 3;
function pendingStudioRole(phase: StudioProject["phase"]): StudioRole {
  return phase === "resolve" ? "studio.resolve" : phase === "assess" ? "studio.assess" : ["analyze", "outline", "lesson_sources", "lesson_outline"].includes(phase) ? "studio.source" : phase === "plan" ? "studio.plan" : phase === "author" ? "studio.author" : phase === "design" ? "studio.design" : phase === "repair" ? "studio.repair" : "studio.review";
}
function studioReviewFeedback(review: import("@/lib/studio").StudioReview | null | undefined): string {
  if (!review) return "";
  return JSON.stringify({ summary: review.summary, issues: review.issues, corrections: review.corrections ?? [], instruction: "Виправ перелічене у попередньому candidate. Збережи коректні частини. Старі зауваження перевір заново за чинним контрактом; не виконуй вимоги, що суперечать йому." });
}

export async function scheduleStudio(familyId: string, id: string, token: string) {
  await enqueueJob(familyId, STUDIO_STEP, { projectId: id, token }, { dedupeKey: `studio:${id}:${token}`, maxAttempts: 1 });
}
export async function startStudio(familyId: string, raw: StudioRequest, requestId: string, revisionRequestId?: string): Promise<string> {
  // D-203: a screenshot is only ever this family's own upload.
  if (raw.media?.some(item => !item.path.startsWith(courseMediaPrefix(familyId)))) throw new Error("Скріншот не знайдено серед твоїх завантажень. Додай його ще раз.");
  const request = await placeStudioRequest(familyId, raw);
  const existing = await readStudioProject(familyId, requestId);
  if (existing) { if (!isDeepStrictEqual(existing.request, request)) throw new Error("Ця чернетка вже має інший запит. Створи нову з оновленими полями."); return requestId; }
  // D-200: an adult course never borrows children's school lessons as its base.
  const available = isAdultStudio(request) ? { topics: [], subjectName: null, fallbackMaterialId: null } : await studioBaseCandidates(familyId, request);
  const source = available.topics.length ? { sources: [], sourceNotes: ["Шукаємо відповідні готові матеріали базового предмета перед зверненням до книги."], baseHref: null, baseTitle: null, subjectName: available.subjectName, sourceCorpus: undefined, sourceSelection: { candidates: available.topics, fallbackMaterialId: available.fallbackMaterialId, selectedIds: [], assessed: false } } : await loadStudioSources(familyId, { ...request, materialId: request.materialId ?? available.fallbackMaterialId });
  const project: StudioProject = { autonomous: true, ...(revisionRequestId ? { revisionRequestId } : {}), version: 1, revision: 0, request, ...source, createdAt: new Date().toISOString(), state: "planning", phase: "sourceSelection" in source ? "resolve" : source.sourceCorpus && source.sourceCorpus.analyzed < source.sourceCorpus.partCount ? "analyze" : "plan", plan: null, units: [], cursor: 0, token: randomUUID(), activeCall: false, spentUsd: 0, heldUsd: 0, feedback: "", error: null, models: [], publication: null };
  const id = await createStudioProject(familyId, project, requestId);
  const saved = await readStudioProject(familyId, id);
  if (saved?.token !== project.token) return id;
  try { await scheduleStudio(familyId, id, project.token); }
  catch { await saveStudioProject(familyId, id, project, { state: "failed", error: "Не вдалося поставити план у чергу. Чернетку збережено; можна повторити." }); }
  return id;
}
/** D-182: a single lesson about a school subject belongs to that subject, as if the parent had chosen it. */
async function placeStudioRequest(familyId: string, request: StudioRequest): Promise<StudioRequest> {
  if (request.subjectId || request.mode !== "course" || isAdultStudio(request) || !isSingleLesson({ request })) return request;
  // Best effort: when the subjects cannot be read, the lesson goes to «Цікаві уроки» as before.
  const data = await Promise.resolve().then(() => forFamily(familyId).select("subjects", "id,name:name_uk").eq("kind", "school_subject").returns<{ id: string; name: string }[]>()).then(r => r.data, () => null);
  const subjectId = guessSchoolSubject([request.title, request.idea], data ?? []);
  return subjectId ? { ...request, subjectId } : request;
}
export function studioNeedsInAppTyping(value: string): boolean {
  return /(?:^|[\s.!?,:;(])(?:\d+[.)]\s*)?(?:введи|введіть|надрукуй|надрукуйте)(?=\s|[«"“]|$)/iu.test(value)
    || /(?:текстов\p{L}*\s+пол|пол\p{L}*\s+(?:для\s+)?відповід|(?:у|в)\s+(?:це\s+)?поле\b|у\s+застосунку\s+(?:напиши|запиши|впиши))/iu.test(value);
}
export function validateStudioLesson(project: StudioProject, raw: unknown, contextIds?: string[]) {
  const parsed = studioAuthorSchema.parse(raw);
  // D-200: an English adult course is voiced in English: every block is en-GB and, like Ukrainian
  // blocks, ordinary text is read as it is (no duplicated narration in the model's answer).
  const english = isEnglishStudio(project.request);
  const generated = english ? { ...parsed, blocks: parsed.blocks.map(block => ({ ...block, narrationLanguage: "en-GB" as const,
    narration: block.kind === "code" || block.narration?.trim() ? block.narration : studioNarrationText({ ...block, narrationLanguage: null }) })) } : parsed;
  const lesson = studioLessonSchema.parse({ ...generated, blocks: generated.blocks.map(block => ({ ...block, narration: studioNarrationText(block) })) });
  if (english) {
    const cyrillic = (value: string) => (value.match(/[\p{Script=Cyrillic}]/gu) ?? []).length;
    const latin = (value: string) => (value.match(/[\p{Script=Latin}]/gu) ?? []).length;
    const learnerText = [lesson.title, ...lesson.objectives, ...lesson.blocks.flatMap(block => [block.title, block.text, block.narration]), ...lesson.questions.flatMap(question => [question.prompt, ...question.options, question.explanation])].join("\n");
    if (cyrillic(learnerText) > latin(learnerText) * 0.02) throw new Error("STUDIO-ENGLISH-CONTENT");
  }
  if (Buffer.byteLength(JSON.stringify(lesson)) > 250000) throw new Error("STUDIO-LESSON-SIZE");
  const ids = new Set(contextIds ?? project.units[project.cursor]?.sourceContext?.ids ?? project.lessonSources?.context?.ids ?? project.sources.map(source => source.id));
  if (lesson.sourceIds.some(id => !ids.has(id))) throw new Error("STUDIO-SOURCE-REF");
  if ((project.request.output !== "practice" && lesson.blocks.reduce((sum, block) => sum + block.text.length, 0) < 1800) || !lesson.blocks.some(block => block.kind === "explanation") || !lesson.blocks.some(block => block.kind === "example") || !lesson.blocks.some(block => ["practice", "steps"].includes(block.kind))) throw new Error("STUDIO-INCOMPLETE-LESSON");
  if (lesson.questions.some(question => new Set(question.options.map(option => option.toLocaleLowerCase("uk").trim())).size !== 3)) throw new Error("STUDIO-DUPLICATE-OPTIONS");
  const needsWrittenAnswer = (value: string) => /(?:^|[\s.!?,:;])(?:\d+[.)]\s*)?(?:напиши|напишіть|запиши|запишіть|впиши|впишіть|введи|введіть|надрукуй|надрукуйте|дай письмову відповідь|дайте письмову відповідь)(?=\s|[«"“])/iu.test(value);
  if (lesson.questions.some(question => needsWrittenAnswer(question.prompt))) throw new Error("STUDIO-TOUCH-QUIZ");
  // Practice text has no input field: «запиши/напиши» means the notebook and is normal in maths.
  // Only an instruction to type into the app makes practice an in-app typing assessment.
  if (lesson.blocks.some(block => block.kind === "practice" && studioNeedsInAppTyping(block.text) && !/за бажанням|необов.?язков/iu.test(block.text))) throw new Error("STUDIO-TYPING-ASSESSMENT");
  if (project.request.targetLanguage) {
    const language = project.request.targetLanguage === "en" ? "en-GB" : "de-DE";
    if (!lesson.blocks.some(block => block.narrationLanguage === language) || !lesson.blocks.some(block => block.kind === "explanation" && /[А-Яа-яІіЇїЄєҐґ]/u.test(block.narration))) throw new Error("STUDIO-LANGUAGE-CONTENT");
    if (lesson.blocks.some(block => block.narrationLanguage === language && (/[\p{Script=Cyrillic}]/u.test(block.narration) || !/[\p{Script=Latin}]/u.test(block.narration)))) throw new Error("STUDIO-NATIVE-NARRATION");
    if (lesson.blocks.some(block => block.narrationLanguage && !["uk-UA", language].includes(block.narrationLanguage))) throw new Error("STUDIO-LANGUAGE-MISMATCH");
  }
  return lesson;
}
/** D-210: providers this step must skip: those that failed for the role and those without money. */
export function studioAvoided(project: Pick<StudioProject, "providerAvoid" | "fundsOut">, role: StudioRole) {
  return [...new Set([...(project.providerAvoid?.[role] ?? []), ...(project.fundsOut ?? [])])];
}
class StudioCapError extends Error {
  constructor(readonly requiredUsd: number, readonly availableUsd: number) { super("STUDIO-CAP"); }
}
function safeStageError(error: unknown): string {
  if (error instanceof StudioCapError) return `STUDIO-CAP: для наступного етапу потрібен резерв $${error.requiredUsd.toFixed(3)}, доступно $${Math.max(0, error.availableUsd).toFixed(3)} після врахованих витрат і збережених резервів. Виклик не запускався. Готові частини збережено; ліміт не збільшено.`;
  if (error instanceof Error && error.message.startsWith("STUDIO-RESULT")) return "STUDIO-RESULT: не вдалося підтвердити збережену відповідь для цього контексту. Новий платний виклик не запускався; резерв не видалено.";
  const name = (error as Error)?.name;
  if (name === "BudgetBlockedError") return "STUDIO-BUDGET: загальний ліміт ШІ призупинив підготовку. Перевір «Бюджет і моделі».";
  if (name === "AiNotConfiguredError") return "STUDIO-CONFIG: перевір OpenAI та налаштування моделей майстерні у «Бюджет і моделі».";
  if (error instanceof Error && error.message === "STUDIO-PLAN-NOTES-CLEANUP") return studioFailureMessage(studioFailureDiagnostic(error, "plan"), false);
  if (error instanceof Error && error.message === "STUDIO-CONTEXT") return "STUDIO-CONTEXT: джерела та результат цього етапу завеликі. Підготуй коротшу частину в новій чернетці або звузь джерела; готові частини тут збережено.";
  if (error instanceof Error && error.message.startsWith("STUDIO-CAP")) return "STUDIO-CAP: наступний виклик перевищив би бюджет проєкту. Збільш ліміт або скороти матеріали; уже готові частини збережено.";
  return "STUDIO-STAGE: етап не завершено. Уже готові матеріали збережено. Перевір бюджет і повтори потрібний етап; невизначений платний виклик залишається в резерві.";
}
export async function runStudioStep(job: JobRow, deadline: number) {
  const id = String(job.payload.projectId ?? ""), token = String(job.payload.token ?? "");
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("Invalid studio project");
  let project = await readStudioProject(job.family_id, id);
  if (!project || project.token !== token || !studioActive(project.state)) return;
  if (deadline - Date.now() < 145000) return { requeue: true as const, delaySeconds: 10 };
  if (project.phase === "publish") {
    const publication = project.publicationRevision ? await prepareStudioPublication(job.family_id, id, project) : project.publication ?? await prepareStudioPublication(job.family_id, id, project);
    project = await saveStudioProject(job.family_id, id, project, { publication });
    await activateStudioPublication(job.family_id, publication, !project.request.subjectId);
    await saveStudioProject(job.family_id, id, project, { state: "published", publicationRevision: false, childAccess: "enabled", error: null });
    await queueStudioDecks(job.family_id, id, project, publication); return;
  }
  // Poll by response ID before rebuilding the book context. Only completed work needs sources.
  const pending = project.pendingModelCall;
  if (project.phase === "author" && pending?.phase === "author" && pending.cursor === project.cursor && pending.background && !await readStudioPaidResult(job.family_id, id, pending)) {
    const background = pending.background;
    const age = Date.now() - background.started;
    let retrieved;
    try { retrieved = await retrieveStudioResponse(background.id, studioAuthorSchema); }
    catch (error) {
      if (error instanceof ProviderError && error.retryable && age < 3600000) return { requeue: true as const, delaySeconds: 15 };
      throw error;
    }
    if ("pending" in retrieved) {
      const last = background.observation;
      if (last?.status !== retrieved.pending || Date.now() - last.at >= 60000) {
        await saveStudioProject(job.family_id, id, project, { pendingModelCall: {
          ...pending, background: { ...background, observation: { status: retrieved.pending, at: Date.now() } },
        } });
      }
      if (age > 3600000) throw new Error("STUDIO-BACKGROUND-WAIT");
      return { requeue: true as const, delaySeconds: 15 };
    }
    const {usage, data} = retrieved;
    const costUsd = estimateCostUsd(background.rates, usage);
    const result = { ...data, model: { provider: "openai", model: background.model }, costUsd };
    await writeStudioPaidResult(job.family_id, id, pending, result);
    await recordCall(job.family_id, { role: background.role, provider: "openai", model: background.model, status: "ok", input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cached_input_tokens: usage.cachedInputTokens ?? 0, cache_write_tokens: 0, latency_ms: age, fallback_used: false, cost_usd: costUsd, ref_table: "jobs", ref_id: id });
  }
  // D-175: research before the plan and the independent plan review run as their own background steps.
  const quality = await qualitySettings(job.family_id).catch(() => DEFAULT_QUALITY_SETTINGS);
  if (project.phase === "plan" && !project.pendingModelCall && !project.regeneration && !project.activeCall) {
    const qualityStep = await runStudioQualityStep(job.family_id, id, project, quality);
    if (qualityStep) return qualityStep;
  }
  if (project.sourceCorpus && !["plan", "publish", "resolve", "assess"].includes(project.phase) && !isStudioSourcePhase(project.phase) && !project.units[project.cursor]?.sourceContext && !(project.lessonSources?.lessonIndex === project.cursor && project.lessonSources.context)) {
    project = await saveStudioProject(job.family_id, id, project, await prepareStudioLessonSources(job.family_id, project));
    if (isStudioSourcePhase(project.phase)) return { requeue: true as const };
  }
  if (project.phase === "lesson_sources" && !project.pendingModelCall && !project.activeCall && !project.regeneration) {
    const prepared = await reusePreparedLessonSources(job.family_id, project);
    if (prepared) {
      await saveStudioProject(job.family_id, id, project, prepared);
      return { requeue: true as const };
    }
  }
  if (project.phase === "author" && project.request.output === "presentation") {
    const sources = await studioLessonModelSources(job.family_id, project);
    await queueStudioPresentation(job.family_id, id, project, sources);
    // D-203: a course of presentations starts its English version too, once the Ukrainian plan is complete.
    if (project.request.alsoEnglish && canMakeEnglishVersion(project)) {
      await startEnglishVersion(job.family_id, id, project).catch(error => console.error("studio english version failed", id, error instanceof Error ? error.message : error));
      project = await readStudioProject(job.family_id, id) ?? project;
    }
    const cursor = project.cursor + 1;
    const finished = cursor >= project.plan!.lessons.length;
    await saveStudioProject(job.family_id, id, project, { cursor: finished ? project.cursor : cursor,
      ...(finished ? { state: "ready" } : { lessonSources: undefined }), error: null });
    return finished ? undefined : { requeue: true as const };
  }
  const sourceTask = isStudioSourcePhase(project.phase) ? await studioSourceTask(job.family_id, project) : null;
  const modelSources = sourceTask?.sources ?? (project.phase === "resolve" ? [] : ["plan", "assess"].includes(project.phase) ? await studioPlanSources(job.family_id, project) : await studioLessonModelSources(job.family_id, project));
  const role: StudioRole = project.phase === "resolve" ? "studio.resolve" : project.phase === "assess" ? "studio.assess" : sourceTask ? "studio.source" : project.phase === "plan" ? "studio.plan" : project.phase === "author" ? "studio.author" : project.phase === "design" ? "studio.design" : project.phase === "repair" ? "studio.repair" : "studio.review";
  const planned = project.plan?.lessons.length ?? 0;
  const planningBatch = { startLesson: planned + 1, count: Math.min(STUDIO_PLAN_BATCH_SIZE, project.request.lessonCount - planned), totalLessons: project.request.lessonCount };
  const schema = project.phase === "resolve" ? studioResolveSchema : project.phase === "assess" ? studioAssessSchema : sourceTask ? studioSourceStageSchema(sourceTask) : project.phase === "plan" ? studioPlanStageSchema(planningBatch.count, modelSources, !!project.sourceCorpus) : project.phase === "author" ? studioAuthorSchema : project.phase === "design" ? studioDesignSchema : project.phase === "repair" ? studioRepairSchema : studioReviewResponseSchema;
  const practice = project.request.output === "practice" && ["studio.author", "studio.review", "studio.repair"].includes(role);
  // D-175: Alex's rules for the planner, author, reviewer and repairer (prompts/owner_rules.md + his own).
  const rules = ["studio.plan", "studio.author", "studio.review", "studio.repair"].includes(role) ? `\n\n${await ownerRules(job.family_id, [isAdultStudio(project.request) ? "adult_course" : project.request.lessonCount > 1 ? "course" : "lesson"], quality)}` : "";
  const system = studioSystem(role) + studioAudienceRules(project.request) + rules + (role === "studio.plan" && studioPlanNeedsApproval(project.request) ? `\n\n${PLAN_AUTHOR_RULES}` : "") + (practice ? "\nОкремий формат «Текстова практика й тести»: коротка довідка, розібрані приклади з логікою кожного кроку й тести з варіантами та поясненням. Основну теорію уроку не дублюй. Для цього формату стислість є вимогою, окремої ілюстрації чи схеми не вимагай; мінімальний обсяг повного уроку та вимога розгорнутого теоретичного викладу не діють. Для домашнього завдання зі щоденника розбери схожі приклади; для вправ із підручника пояснюй задані номери, якщо їх надано. Письмові завдання пропонуй лише за явним запитом тата." : "");
  const planContext = project.plan ? { ...project.plan, lessons: project.phase === "plan" ? project.plan.lessons.slice(-STUDIO_PLAN_BATCH_SIZE) : project.plan.lessons.slice(Math.max(0, project.cursor - 2), project.cursor + 3) } : null;
  const candidate = !sourceTask && !["resolve", "assess"].includes(project.phase) && project.units[project.cursor] ? studioModelLesson(project.units[project.cursor]!.content) : null;
  const rejected = project.regeneration ? await readStudioPaidResult(job.family_id, id, project.regeneration.pending) : null;
  const review = project.units[project.cursor]?.review;
  const part = project.phase === "repair" ? project.repairPart : undefined;
  const partCount = Math.max(1, review?.corrections?.length ?? 0, review?.issues.length ?? 0);
  const focusedReview = part !== undefined && review ? {
    verdict: review.verdict, issues: review.issues.slice(part, part + 1), corrections: review.corrections?.slice(part, part + 1),
    ...(partCount === 1 ? { summary: review.summary } : {}),
  } : review;
  const prompt = JSON.stringify({ request: sourceTask?.scope === "book" ? { purpose: "Незалежний від конкретного курсу огляд усіх наданих частин джерела" } : { ...project.request, hasSelectedMaterial: !!project.request.materialId, sourceText: undefined, subjectId: undefined, topicId: undefined, materialId: undefined }, subject: sourceTask?.scope === "book" ? null : project.subjectName, baseTitle: sourceTask?.scope === "book" ? null : project.baseTitle, plan: sourceTask?.scope === "book" ? null : planContext, ...(project.phase === "plan" ? { planningBatch, ...(project.planFixes ? { reviewerFixes: project.planFixes } : {}), ...(project.planNotes?.length ? { parentPlanNotes: project.planNotes } : {}), ...(project.planPrevious ? { previousPlan: { ...project.planPrevious, lessons: project.planPrevious.lessons.slice(planned, planned + planningBatch.count) } } : {}) } : {}), ...(project.research && !("skipped" in project.research) && ["plan", "author", "review", "repair"].includes(project.phase) ? { research: briefForAuthor(project.research) } : {}), currentLesson: sourceTask?.scope === "book" || project.phase === "plan" ? null : project.plan?.lessons[project.cursor] ?? null, sources: modelSources, sourceNotes: sourceTask?.scope === "book" ? [] : project.sourceNotes, ...(project.phase === "resolve" ? { selectedTopicId: project.request.topicId, availableTopics: project.sourceSelection?.candidates.map(({ id, subjectId, title, pageFrom, pageTo }) => ({ id, subjectId, title, pageFrom, pageTo })) } : {}), ...(sourceTask ? { sourceTask: { scope: sourceTask.scope, reducing: sourceTask.reducing, fromPart: sourceTask.fromPart, toPart: sourceTask.toPart, verifiedQuotes: sourceTask.verifiedQuotes } } : {}), feedback: sourceTask?.scope === "book" ? "" : part !== undefined ? project.revisionInstructions ?? "" : project.feedback, ...(part !== undefined ? { repairTask: { index: part, count: partCount, instruction: "Виконай лише поточне зауваження з candidate.review. Поверни тільки потрібні зміни. Решту полів залиш порожніми або null за схемою." } } : {}), ...(project.regeneration ? { validationRepair: { diagnostic: project.regeneration.diagnostic, rejectedResult: rejected?.result, instruction: "Виправ саме цю помилку за поточною схемою. Збережи правильний зміст; не повторюй відхилену відповідь." } } : {}), ...(candidate ? { candidate: { content: project.phase === "design" ? { title: candidate!.title, objectives: candidate!.objectives, blocks: candidate!.blocks } : candidate, visuals: project.units[project.cursor]!.visuals, parentSelectedIllustrations: project.units[project.cursor]!.illustrations?.map(({ title, caption, blockIndex, sourceUrl }) => ({ title, caption, blockIndex, sourceUrl })), ...(project.phase === "repair" ? { review: focusedReview } : {}) } } : {}) });
  if (Buffer.byteLength(system + prompt + JSON.stringify(schema.toJSONSchema())) > 250000) throw new Error("STUDIO-CONTEXT");
  const context = JSON.parse(prompt); if (context.request) delete context.request.budgetUsd;
  const inputHash = createHash("sha256").update(JSON.stringify({ phase: project.phase, cursor: project.cursor, context })).digest("hex");
  let result: StudioPaidModelResult;
  if (project.pendingModelCall) {
    const pending = project.pendingModelCall;
    const saved = await readStudioPaidResult(job.family_id, id, pending);
    if (saved) result = saved;
    else throw new Error("STUDIO-UNCERTAIN-CALL");
  } else {
    if (project.activeCall) throw new Error("STUDIO-UNCERTAIN-CALL");
    const config = await studioModelConfig(job.family_id, role, project.unavailableSpecialists?.includes(role), studioAvoided(project, role));
    // Hand the job to a fresh worker before reserving or sending a paid call.
    if (deadline - Date.now() < (config.route.params.timeout_ms ?? 120000) + 25000) {
      return { requeue: true as const, delaySeconds: 1 };
    }
    const reserved = studioReservation(system, prompt, schema, config.route.params.max_tokens!, config.rates);
    if (project.spentUsd + project.heldUsd + reserved > project.request.budgetUsd) throw new StudioCapError(reserved, project.request.budgetUsd - project.spentUsd - project.heldUsd);
    const pending = { id: randomUUID(), phase: project.phase, cursor: project.cursor, inputHash, reservedUsd: reserved, billed: false };
    project = await saveStudioProject(job.family_id, id, project, { activeCall: true, heldUsd: project.heldUsd + reserved, pendingModelCall: pending });
    try { result = await callStudioModel(job.family_id, id, role, system, prompt, schema, config); }
    catch (error) {
      if (error instanceof BackgroundResponsePending) {
        const current = await readStudioProject(job.family_id, id);
        if (!current || current.pendingModelCall?.id !== pending.id) throw new Error("STUDIO-RESULT-CONTEXT");
        await saveStudioProject(job.family_id, id, current, { pendingModelCall: { ...pending, background: { id: error.responseId, started: Date.now(), model: config.route.primary_model, role: config.route.role, rates: config.rates } } });
        return { requeue: true as const, delaySeconds: 15 };
      }
      // D-210: no money, or no answer in time → the same step goes to the next of the three AIs at once.
      const funds = error instanceof ProviderError && (error.code === "quota" || error.status === 402);
      const current = project;
      const switchProvider = async () => {
        const project = current;
        const provider = config.route.primary_provider;
        const fundsOut = funds ? [...new Set([...(project.fundsOut ?? []), provider])] : project.fundsOut;
        const uncertain = !(error instanceof ProviderError) || error.status === null;
        await saveStudioProject(job.family_id, id, project, {
          activeCall: false, pendingModelCall: undefined,
          // An unanswered call may still be billed: keep its reserve, as the transport retry does.
          ...(uncertain ? { unresolvedModelCalls: [...(project.unresolvedModelCalls ?? []), pending] } : { heldUsd: Math.max(0, project.heldUsd - reserved) }),
          providerAvoid: { ...project.providerAvoid, [role]: [...new Set([...(project.providerAvoid?.[role] ?? []), provider])] },
          ...(fundsOut ? { fundsOut } : {}),
        });
        console.warn("studio provider switch", id, role, provider, funds ? "funds" : error instanceof ProviderError ? error.code ?? error.status : "error");
        return { requeue: true as const, delaySeconds: 1 };
      };
      if (project.autonomous && !config.specialist && (funds || (error instanceof ProviderError && error.code === "timeout"))) return switchProvider();
      if (project.autonomous && project.lastTransportRetryHash !== inputHash && error instanceof ProviderError && error.retryable && (error.status === null || error.status >= 500)) {
        await saveStudioProject(job.family_id, id, project, {
          activeCall: false, pendingModelCall: undefined, lastTransportRetryHash: inputHash,
          unresolvedModelCalls: [...(project.unresolvedModelCalls ?? []), pending],
          ...(config.specialist ? { unavailableSpecialists: [...(project.unavailableSpecialists ?? []), role] } : {}),
        });
        return { requeue: true as const, delaySeconds: 10 };
      }
      if (config.specialist && error instanceof ProviderError && [400, 401, 402, 403, 404, 429].includes(error.status ?? 0)) {
        await saveStudioProject(job.family_id, id, project, {
          unavailableSpecialists: [...(project.unavailableSpecialists ?? []), role],
          activeCall: false, pendingModelCall: undefined, heldUsd: Math.max(0, project.heldUsd - reserved),
        });
        return { requeue: true as const, delaySeconds: 1 };
      }
      if (error instanceof ProviderError && error.status === 429 && project.lastRateLimitRetryHash !== inputHash) {
        await saveStudioProject(job.family_id, id, project, {
          activeCall: false,
          pendingModelCall: undefined,
          heldUsd: Math.max(0, project.heldUsd - reserved),
          lastRateLimitRetryHash: inputHash,
        });
        return { requeue: true as const, delaySeconds: 30 };
      }
      // D-210: an outage that survived one retry, a repeated rate limit or a rejected key → next AI.
      if (project.autonomous && error instanceof ProviderError && (error.status === null || error.status >= 500 || [401, 403, 404, 429].includes(error.status))) return switchProvider();
      if (error instanceof AiNotConfiguredError || error instanceof BudgetBlockedError || (error instanceof ProviderError && error.status !== null && error.status >= 400 && error.status < 500 && ![408, 409].includes(error.status))) await saveStudioProject(job.family_id, id, project, { activeCall: false, pendingModelCall: undefined, heldUsd: Math.max(0, project.heldUsd - reserved) });
      throw error;
    }
    await writeStudioPaidResult(job.family_id, id, pending, result);
  }
  if (!project.pendingModelCall!.billed) {
    project = await saveStudioProject(job.family_id, id, project, { activeCall: false, heldUsd: Math.max(0, project.heldUsd - project.pendingModelCall!.reservedUsd), spentUsd: project.spentUsd + result.costUsd, models: [...project.models, { role: pendingStudioRole(project.pendingModelCall!.phase), model: `${result.model.provider}/${result.model.model}`, costUsd: result.costUsd }], pendingModelCall: { ...project.pendingModelCall!, billed: true } });
  }
  if (project.pendingModelCall!.phase !== project.phase || project.pendingModelCall!.cursor !== project.cursor || project.pendingModelCall!.inputHash !== inputHash) throw new Error("STUDIO-RESULT-CONTEXT");
  const changes: Partial<StudioProject> = {};
  try {
  // Re-check a saved paid response with the current parser: envelope repairs added later must work without a new paid call.
  if (result.failure && ["STUDIO-AI-OUTPUT-SCHEMA", "STUDIO-AI-JSON"].includes(result.failure.code)) {
    const recovered = parseStructuredOutput(schema, result.result, sourceTask ? mergeStudioSourceNotes : undefined);
    if (recovered.success) result = { ...result, result: recovered.data, failure: undefined };
  }
  if (result.failure) throw new StudioCapturedOutputError(result.failure);
  if (project.phase === "resolve") Object.assign(changes, await applyStudioResolution(job.family_id, project, result.result));
  else if (project.phase === "assess") Object.assign(changes, await applyStudioAssessment(job.family_id, project, modelSources, result.result));
  else if (sourceTask) Object.assign(changes, await applyStudioSourceTask(job.family_id, project, sourceTask, result.result));
  else if (project.phase === "plan") {
    const batch = studioPlanBatchSchema.parse(result.result);
    if (batch.lessons.length !== planningBatch.count) throw new Error("STUDIO-PLAN-COUNT");
    const lessons = [...(project.plan?.lessons ?? []), ...batch.lessons];
    if (new Set(lessons.map(lesson => lesson.title.toLocaleLowerCase("uk").trim())).size !== lessons.length) throw new Error("STUDIO-PLAN-DUPLICATE");
    const plan = project.plan ? { ...project.plan, lessons, sourceExclusions: [...new Map([...(project.plan.sourceExclusions ?? []), ...(batch.sourceExclusions ?? [])].map(item => [item.sourceId, item])).values()] } : batch;
    await validateStudioSourcePlan(job.family_id, project, plan, lessons.length === project.request.lessonCount);
    const planComplete = lessons.length === project.request.lessonCount;
    Object.assign(changes, { plan, state: planComplete ? "plan_ready" : "planning" });
    // D-236 (Alex 2026-12-19): the English version starts with the Ukrainian course title; its own English
    // title comes with the plan and replaces it everywhere the course is named.
    if (isEnglishStudio(project.request) && project.request.versionOf && plan.title.trim() && plan.title.trim() !== project.request.title)
      changes.request = studioRequestSchema.parse({ ...project.request, title: plan.title.trim().slice(0, 200) });
    // D-175: a complete plan first goes to the independent reviewer (next background step).
    if (planComplete && quality.research && (studioPlanNeedsApproval(project.request) || (project.planReview?.length ?? 0) < 2)) Object.assign(changes, { state: "planning", planReviewDue: true });
    else if (planComplete && project.autonomous && !studioPlanNeedsApproval(project.request)) Object.assign(changes, { state: "generating", phase: "author", cursor: 0 });
  } else {
    const units = [...project.units];
    if (project.phase === "author") {
      units[project.cursor] = { ...units[project.cursor], content: validateStudioLesson(project, result.result, modelSources.map(source => source.id)), sourceContext: project.units[project.cursor]?.sourceContext ?? project.lessonSources?.context, visuals: units[project.cursor]?.visuals ?? [], review: null }; changes.phase = project.request.output === "practice" ? "review" : "design";
    } else if (project.phase === "design") {
      const { visuals } = studioDesignSchema.parse(result.result);
      if (visuals.some(visual => visual.blockIndex >= units[project.cursor]!.content.blocks.length || (visual.kind === "dimensions" && (!visual.width || !visual.height || !visual.unit)))) throw new Error("STUDIO-VISUAL-REF");
      units[project.cursor] = { ...units[project.cursor]!, visuals }; changes.phase = "review";
    } else if (project.phase === "repair") {
      const repaired = applyStudioRepair(units[project.cursor]!, result.result);
      validateStudioLesson(project, repaired.unit.content, modelSources.map(source => source.id));
      units[project.cursor] = repaired.unit;
      Object.assign(changes, { phase: "review", repairAdvice: repaired.diagnosis, feedback: `${studioReviewFeedback(project.units[project.cursor]!.review)}\nДіагностичне виправлення: ${repaired.diagnosis}\nПеревір за контрактом незалежно, не довіряй висновку редактора без перевірки: ${repaired.reviewAdvice}` });
      if (part !== undefined && part + 1 < partCount) {
        units[project.cursor] = { ...repaired.unit, review: review ?? null };
        Object.assign(changes, { phase: "repair", repairPart: part + 1 });
      } else changes.repairPart = undefined;
    } else {
      const review = studioReviewResponseSchema.parse(result.result);
      if (review.corrections.some(fix => (fix.blockIndex !== null && fix.blockIndex >= units[project.cursor]!.content.blocks.length) || (fix.visualIndex !== null && fix.visualIndex >= units[project.cursor]!.visuals.length))) throw new Error("STUDIO-CORRECTION-REF");
      if (review.verdict !== "pass" && (!review.corrections.length || review.corrections.length !== review.issues.length)) throw new Error("STUDIO-CORRECTION-MISSING");
      if (review.verdict === "pass" && (review.issues.length || review.corrections.length)) throw new Error("STUDIO-REVIEW-CONFLICT");
      const round = (units[project.cursor]!.reviewRound ?? 0) + 1;
      const fingerprint = createHash("sha256").update(JSON.stringify({ content: units[project.cursor]!.content, visuals: units[project.cursor]!.visuals, corrections: review.corrections.map(fix => JSON.stringify(fix)).sort(), issues: [...review.issues].sort() })).digest("hex");
      const stuck = review.verdict !== "pass" && units[project.cursor]!.lastReviewFingerprint === fingerprint;
      const failures = review.verdict === "pass" ? 0 : (project.consecutiveReviewFailures ?? 0) + 1;
      const unresolved = stuck || failures >= 3;
      const escalate = unresolved && !project.reviewRepairAttempted && !project.reviewOnly;
      const stop = !!project.reviewOnly || (unresolved && !escalate);
      changes.consecutiveReviewFailures = failures;
      const nextPhase = review.corrections.length && review.corrections.every(fix => fix.role === "design") ? "design" : failures <= 2 ? "repair" : "author";
      units[project.cursor] = { ...units[project.cursor]!, review, reviewRound: round, lastReviewFingerprint: review.verdict === "pass" ? null : fingerprint };
      await saveStudioReviewEvent(job.family_id, id, project.pendingModelCall?.id ?? token, project.pendingModelCall ? 0 : project.revision, { at: new Date().toISOString(), lessonIndex: project.cursor, round, review, next: review.verdict === "pass" ? "ready" : project.reviewOnly ? "parent" : stop ? "stopped" : escalate ? "repair" : nextPhase });
      // A lesson the agents could not settle waits for the parent, but the rest of the course keeps being prepared.
      const pendingLesson = stop && !project.reviewOnly ? project.plan!.lessons.findIndex((_lesson, index) => index !== project.cursor && !units[index]) : -1;
      if (stop && !project.reviewOnly) units[project.cursor] = { ...units[project.cursor]!, parentAttention: true };
      if (review.verdict !== "pass" && pendingLesson >= 0) Object.assign(changes, { state: "generating", phase: "author", cursor: pendingLesson, feedback: "", revisionInstructions: "", reviewRepairAttempted: false, consecutiveReviewFailures: 0, repairAdvice: "", reviewAutomationStopped: false, error: null });
      else if (review.verdict !== "pass") Object.assign(changes, { state: stop ? "needs_changes" : "generating", phase: escalate ? "repair" : nextPhase, reviewRepairAttempted: project.reviewRepairAttempted || escalate, reviewAutomationStopped: stop, error: stop && !project.reviewOnly ? "STUDIO-NO-PROGRESS: після доопрацювання й незалежної перевірки залишилися блокувальні зауваження. Нові платні етапи зупинено. Переглянь рецензію та діагноз нижче; матеріал збережено." : null, feedback: `${studioReviewFeedback(review)}\nПобажання тата: ${project.revisionInstructions ?? project.editorNotes?.at(-1)?.text ?? ""}` });
      else {
        const next = project.plan!.lessons.findIndex((_lesson, index) => units[index]?.review?.verdict !== "pass" && !units[index]?.parentAttention);
        const waiting = project.plan!.lessons.findIndex((_lesson, index) => !!units[index]?.parentAttention && units[index]?.review?.verdict !== "pass");
        if (next < 0 && waiting >= 0) Object.assign(changes, { state: "needs_changes", cursor: waiting, reviewOnly: false, reviewAutomationStopped: true, reviewRepairAttempted: true, error: "STUDIO-NO-PROGRESS: решту уроків підготовлено. Цей урок після кількох автоматичних доопрацювань ще має зауваження рецензента: переглянь і обери «Виправити» або опублікуй після перевірки." });
        else if (next < 0) { changes.state = "ready"; changes.reviewOnly = false; changes.reviewAutomationStopped = false; changes.error = null; }
        else Object.assign(changes, { ...(project.reviewOnly ? { state: "paused", reviewOnly: false, error: "Повторну рецензію цього уроку завершено. Решту курсу збережено; продовж підготовку окремо." } : {}), cursor: next, phase: "author", feedback: "", revisionInstructions: "", reviewRepairAttempted: false, consecutiveReviewFailures: 0, repairAdvice: "", reviewAutomationStopped: false });
      }
    }
    changes.units = units;
  }
  } catch (error) {
    const diagnostic = studioFailureDiagnostic(error, project.phase);
    if (project.phase === "repair" && diagnostic.code === "STUDIO-AI-INCOMPLETE" && !project.reviewOnly && review && part === undefined && project.pendingModelCall?.billed) {
      await saveStudioProject(job.family_id, id, project, { activeCall: false, pendingModelCall: undefined, regeneration: undefined, repairPart: 0 });
      return { requeue: true as const };
    }
    // Agents fix their own content/structure errors: each new attempt sees the rejected answer and the exact diagnostic.
    // The project budget still caps spending (STUDIO-CAP); only after several failed attempts does a person need to look.
    const attempt = project.regeneration ? (project.regeneration.attempt ?? 1) + 1 : 1;
    if ((project.autonomous || diagnostic.code === "STUDIO-AI-INCOMPLETE") && diagnostic.category === "content" && attempt <= STUDIO_AUTO_REGENERATIONS && project.pendingModelCall?.billed && !project.reviewOnly) {
      await saveStudioProject(job.family_id, id, project, {
        activeCall: false, pendingModelCall: undefined,
        regeneration: { pending: project.pendingModelCall, diagnostic, attempt },
      });
      return { requeue: true as const };
    }
    // D-210: three attempts by one AI did not give a usable answer → the next AI tries, with the same diagnostic.
    const author = result.model.provider, tried = [...new Set([...(project.providerAvoid?.[role] ?? []), author])];
    if (project.autonomous && diagnostic.category === "content" && project.pendingModelCall?.billed && !project.reviewOnly && studioAlternative([...tried, ...(project.fundsOut ?? [])])) {
      await saveStudioProject(job.family_id, id, project, {
        activeCall: false, pendingModelCall: undefined, providerAvoid: { ...project.providerAvoid, [role]: tried },
        regeneration: { pending: project.pendingModelCall, diagnostic, attempt: 1 },
      });
      return { requeue: true as const };
    }
    await saveStudioProject(job.family_id, id, project, { activeCall: false, state: "failed", failureDiagnostic: diagnostic, error: studioFailureMessage(diagnostic, true) }); return;
  }
  const next = await saveStudioProject(job.family_id, id, project, { ...changes, pendingModelCall: undefined, regeneration: undefined, failureDiagnostic: undefined, error: changes.error ?? null,
    // D-210: the main AI gets the next step again; a provider without money stays skipped.
    ...(project.providerAvoid?.[role] ? { providerAvoid: { ...project.providerAvoid, [role]: undefined } } : {}) });
  // D-200: «українська + англійська» — the English version starts once the Ukrainian plan is complete.
  // It waits for authoring to begin, so the plan has passed the independent plan review first.
  if (next.request.alsoEnglish && canMakeEnglishVersion(next) && ["author", "design", "review", "repair"].includes(next.phase)) {
    await startEnglishVersion(job.family_id, id, next).catch(error => console.error("studio english version failed", id, error instanceof Error ? error.message : error));
  }
  if (next.state === "ready" && project.state !== "ready" && !next.publication) await queueStudioDraftDecks(job.family_id, id, next);
  // D-264: without the plan review this is the last step of the plan, so a remark that came meanwhile is taken here.
  if (next.state === "plan_ready" && studioPlanNeedsApproval(next.request) && await reviseByWaitingNotes(job.family_id, id, next)) return { requeue: true as const };
  if (studioActive(next.state)) return { requeue: true as const };
}
export async function resumeStudio(familyId: string, id: string, revision: number, command: "approve" | "revise_plan" | "retry" | "revise" | "publish" | "review" | "regenerate" | "restart", plan?: StudioPlan, feedback = "", budgetUsd?: number, lessonIndex?: number, revisionRequestId?: string, learner?: { age: number; grade: number }, media?: StudioRequest["media"]) {
  const project = await readStudioProject(familyId, id);
  if (!project || project.revision !== revision || studioActive(project.state) || (["published", "withdrawn"].includes(project.state) && command !== "revise")) throw new Error("Онови чернетку перед дією.");
  if (project.pendingModelCall && !["retry", "regenerate", "restart"].includes(command)) throw new Error("Спочатку повторно перевір збережену відповідь або явно згенеруй нову; контекст незавершеного виклику не змінено.");
  if (project.pendingModelCall && learner && (learner.age !== project.request.age || learner.grade !== project.request.grade)) throw new Error("Спочатку опрацюй збережену відповідь; вік і клас незавершеного етапу не змінено.");
  const token = randomUUID();
  let changes: Partial<StudioProject> = { ...(revisionRequestId ? { revisionRequestId } : {}), token, activeCall: false, error: null, failureDiagnostic: undefined, reviewOnly: ["retry", "regenerate", "restart"].includes(command) && project.reviewOnly === true };
  if (budgetUsd !== undefined) changes.request = { ...project.request, budgetUsd };
  if (learner) changes.request = { ...(changes.request ?? project.request), age: learner.age, grade: learner.grade };
  if (command === "approve") {
    if (project.state !== "plan_ready" || !plan || plan.lessons.length !== project.request.lessonCount) throw new Error("Перевір план та кількість уроків.");
    await validateStudioSourcePlan(familyId, project, plan);
    // D-217: screenshots added while reviewing the plan go to every module of the course.
    if (media?.some(item => !item.path.startsWith(courseMediaPrefix(familyId)))) throw new Error("Скріншот не знайдено серед твоїх завантажень.");
    if (media !== undefined) changes.request = studioRequestSchema.parse({ ...(changes.request ?? project.request), media: media.length ? media : undefined });
    changes = { ...changes, plan, state: "generating", phase: "author", cursor: 0, units: [], lessonSources: undefined };
  } else if (command === "revise_plan") {
    // D-264: the parent sends the plan back to the team with a comment, or just to clear the reviewer's remarks.
    if (project.state !== "plan_ready") throw new Error("План можна доопрацювати, доки його не погоджено.");
    if (media?.some(item => !item.path.startsWith(courseMediaPrefix(familyId)))) throw new Error("Скріншот не знайдено серед твоїх завантажень.");
    if (media !== undefined) changes.request = studioRequestSchema.parse({ ...(changes.request ?? project.request), media: media.length ? media : undefined });
    changes = { ...changes, ...planRevision(plan ? { ...project, plan } : project, feedback) };
  } else if (command === "publish") {
    if (isAdultStudio(project.request)) throw new Error("Курс для дорослих не публікується дитині. Він піде на канал дорослих курсів.");
    if (project.request.output === "presentation" || project.state !== "ready" || project.units.length !== project.plan?.lessons.length || project.units.some(unit => unit.review?.verdict !== "pass")) throw new Error("Спочатку потрібні готові уроки й позитивна рецензія.");
    changes = { ...changes, state: "publishing", phase: "publish" };
  } else if (command === "regenerate") {
    if (project.state !== "failed" || !project.pendingModelCall?.billed || project.failureDiagnostic?.category !== "content") throw new Error("Нова відповідь доступна після підтвердженої помилки збереженого результату.");
    changes = { ...changes, pendingModelCall: undefined, regeneration: { pending: project.pendingModelCall, diagnostic: project.failureDiagnostic }, state: ["resolve", "assess", "analyze", "outline", "plan"].includes(project.phase) ? "planning" : "generating" };
  } else if (command === "restart") {
    if (!["failed", "paused"].includes(project.state) || !project.pendingModelCall || project.pendingModelCall.billed) throw new Error("Платний повтор доступний лише для виклику без підтвердженої відповіді.");
    changes.state = ["resolve", "assess", "analyze", "outline", "plan"].includes(project.phase) ? "planning" : "generating";
  } else if (command === "review") {
    const cursor = lessonIndex ?? project.cursor;
    if (!["failed", "paused", "needs_changes"].includes(project.state) || project.phase === "publish" || !project.plan || !Number.isSafeInteger(cursor) || !project.plan.lessons[cursor] || !project.units[cursor]) throw new Error("Повторна рецензія доступна для збереженого чернеткового уроку після зупинки.");
    const units = project.units.map((unit, index) => index === cursor ? { ...unit, lastReviewFingerprint: null, parentAttention: undefined } : unit);
    changes = { ...changes, units, cursor, phase: "review", state: "generating", reviewOnly: true, reviewAutomationStopped: false, reviewRepairAttempted: false, consecutiveReviewFailures: 0, repairAdvice: "", feedback: "Незалежно перевір поточний готовий урок за актуальним контрактом. Попередні зауваження не є доказом помилки. Після вердикту підготовка зупиниться для батьківського рішення." };
  } else if (command === "revise") {
    const cursor = lessonIndex ?? project.cursor;
    if (!["needs_changes", "ready", "published", "withdrawn"].includes(project.state) || !Number.isSafeInteger(cursor) || !project.units[cursor]) throw new Error("Немає уроку для виправлення.");
    if (["published", "withdrawn"].includes(project.state) && !feedback.trim()) throw new Error("Опиши, що потрібно виправити в опублікованому уроці.");
    if (project.request.materialId && !project.sourceCorpus && !project.pendingModelCall) changes = { ...changes, ...await loadStudioSources(familyId, changes.request ?? project.request) };
    const review = project.units[cursor]!.review;
    // Only structured, exclusively visual corrections can skip authoring. Legacy reviews
    // and parent instructions still receive a full, contextual revision.
    const designOnly = !feedback.trim() && review?.corrections?.length && review.corrections.every(fix => fix.role === "design");
    const units = project.units.map((unit, index) => index === cursor ? { ...unit, lastReviewFingerprint: null, parentAttention: undefined } : unit);
    changes = { ...changes, units, reviewAutomationStopped: false, reviewRepairAttempted: false, consecutiveReviewFailures: 0, repairAdvice: "", revisionInstructions: feedback.trim(), state: "generating", publicationRevision: project.publicationRevision || !!project.publication, childAccess: studioPublicationVisible(project) ? "enabled" : "disabled", editorNotes: [...(project.editorNotes ?? []), { at: new Date().toISOString(), lessonIndex: cursor, text: feedback.trim() || "Виправити зауваження рецензента" }].slice(-30), phase: designOnly ? "design" : "author", cursor, feedback: `${studioReviewFeedback(review)}\nПобажання тата: ${feedback}` };
  } else {
    if (!["failed", "paused"].includes(project.state)) throw new Error("Продовження доступне після паузи або збою етапу.");
    if (project.request.materialId && !project.sourceCorpus && !project.pendingModelCall) changes = { ...changes, ...await loadStudioSources(familyId, changes.request ?? project.request) };
    changes.state = ["resolve", "assess", "analyze", "outline", "plan"].includes(project.phase) ? "planning" : project.phase === "publish" ? "publishing" : "generating";
  }
  if (["retry", "restart"].includes(command) && project.pendingModelCall && !project.pendingModelCall.billed) {
    const receipt = await readStudioPaidResult(familyId, id, project.pendingModelCall);
    if (!receipt && !project.pendingModelCall.background && command === "retry") {
      const uncertain = studioFailureDiagnostic(new Error("STUDIO-AI-UNCERTAIN"), project.phase);
      await saveStudioProject(familyId, id, project, { ...changes, state: "failed", failureDiagnostic: project.failureDiagnostic ?? uncertain, error: studioFailureMessage(uncertain, false) });
      return;
    }
    if (!receipt && !project.pendingModelCall.background && command === "restart" && project.phase === "lesson_sources" && project.lessonSources) {
      changes.lessonSources = { ...project.lessonSources, recoverySlice: project.lessonSources.recoverySlice ?? 0 };
    }
    if (!receipt && !project.pendingModelCall.background) Object.assign(changes, { pendingModelCall: undefined, unresolvedModelCalls: [...(project.unresolvedModelCalls ?? []), project.pendingModelCall] });
  }
  if (changes.sourceCorpus && !project.sourceCorpus) Object.assign(changes, { state: "planning", phase: "analyze", plan: null, lessonSources: undefined, cursor: 0 });
  const next = await saveStudioProject(familyId, id, project, changes);
  try { await scheduleStudio(familyId, id, token); }
  catch { await saveStudioProject(familyId, id, next, { state: "failed", error: "Чернетку збережено, але черга недоступна. Повтори етап пізніше." }); }
}
export async function resumeLegacyStudioReview(familyId: string, id: string) {
  const project = await readStudioProject(familyId, id);
  if (project && studioCanResumeIncompleteRepair(project)) {
    const token = randomUUID();
    const next = await saveStudioProject(familyId, id, project, {
      token, state: "generating", repairPart: 0, regeneration: undefined, pendingModelCall: undefined, failureDiagnostic: undefined, error: null,
    });
    try { await scheduleStudio(familyId, id, token); }
    catch { return saveStudioProject(familyId, id, next, { state: "failed", error: "Не вдалося відновити чергу редактора." }); }
    return next;
  }
  if (!project || !studioCanAutoResumeReview(project)) return project;
  const review = project.units[project.cursor]?.review;
  if (!review || review.verdict === "pass") return project;
  const token = randomUUID();
  const next = await saveStudioProject(familyId, id, project, { token, state: "generating", phase: project.reviewAutomationStopped ? "repair" : review.corrections?.length && review.corrections.every(fix => fix.role === "design") ? "design" : "author", reviewRepairAttempted: project.reviewAutomationStopped || project.reviewRepairAttempted, reviewAutomationStopped: false, revisionInstructions: project.revisionInstructions ?? project.editorNotes?.at(-1)?.text ?? "", error: null, feedback: `${studioReviewFeedback(review)}\nПобажання тата: ${project.revisionInstructions ?? project.editorNotes?.at(-1)?.text ?? ""}` });
  try { await scheduleStudio(familyId, id, token); }
  catch { return saveStudioProject(familyId, id, next, { state: "failed", error: "Не вдалося продовжити цикл рецензії. Чернетку збережено." }); }
  return next;
}
export async function pauseStudio(familyId: string, id: string, revision: number) {
  const project = await readStudioProject(familyId, id);
  if (!project || revision > project.revision || !["planning", "generating"].includes(project.state)) throw new Error("Стан уже змінився. Онови сторінку перед паузою.");
  return saveStudioProject(familyId, id, project, { state: "paused", token: randomUUID(), activeCall: false, error: "Підготовку призупинено. Готові частини збережено. Уже розпочатий виклик ШІ може завершитися й бути оплаченим; його резерв залишається врахованим у ліміті." });
}
export async function failStudioStep(job: JobRow, error: unknown) {
  const id = String(job.payload.projectId ?? ""); const project = await readStudioProject(job.family_id, id);
  if (!project || project.token !== job.payload.token || !studioActive(project.state)) return;
  if (error instanceof StudioNoProviderError) {
    // D-210: every AI was tried. Name the ones without money: the parent tops up, the supervisor continues.
    const funds = project.fundsOut ?? [];
    const diagnostic = { phase: project.phase, code: funds.length ? "STUDIO-AI-FUNDS" : "STUDIO-AI-ALL-PROVIDERS", paths: [], category: "processing" as const, at: new Date().toISOString(), ...(funds[0] ? { provider: funds[0] } : {}) };
    const names = (list: string[]) => list.map(item => STUDIO_PROVIDER_NAMES[item] ?? item).join(", ");
    const message = funds.length
      ? `STUDIO-AI-FUNDS · етап ${project.phase}: закінчились кошти в ${names(funds)}${error.tried.some(item => !funds.includes(item)) ? `; ${names(error.tried.filter(item => !funds.includes(item)))} теж не відповів` : ""}. Готові частини збережено. Поповни баланс — підготовка продовжиться сама протягом години (або натисни «Перезапустити»).`
      : `STUDIO-AI-ALL-PROVIDERS · етап ${project.phase}: жоден із трьох ШІ (${names(error.tried)}) зараз не відповів. Готові частини збережено; підготовка автоматично повториться за кілька хвилин.`;
    await saveStudioProject(job.family_id, id, project, { state: "failed", activeCall: false, failureDiagnostic: diagnostic, error: message });
    return;
  }
  await saveStudioProject(job.family_id, id, project, { state: "failed", failureDiagnostic: studioFailureDiagnostic(error, project.phase), error: error instanceof ProviderError ? studioFailureMessage(studioFailureDiagnostic(error, project.phase), false) : safeStageError(error) });
}
/** Project-specific CAS claim: does not start unrelated ingest/warmup jobs. Compatible with generic claim_jobs leases. */
export async function runStudioQueue(familyId: string, projectId: string, token: string, budgetMs = 255000) {
  const scope = forFamily(familyId); const deadline = Date.now() + budgetMs;
  for (let processed = 0; processed < 12 && Date.now() < deadline - 15000; processed++) {
    const found = await scope.select("jobs", "*").eq("type", STUDIO_STEP).eq("status", "queued").eq("payload->>projectId", projectId).eq("payload->>token", token).lte("run_after", new Date().toISOString()).limit(1).maybeSingle<JobRow>();
    if (found.error) throw new Error("Studio queue read failed"); if (!found.data) return;
    const row = found.data;
    const claimed = await scope.update("jobs", { status: "running", attempts: row.attempts + 1, locked_until: new Date(Date.now() + 300000).toISOString() }).eq("id", row.id).eq("status", "queued").select("*").maybeSingle<JobRow>();
    if (claimed.error) throw new Error("Studio queue claim failed"); if (!claimed.data) return;
    try {
      const outcome = await runStudioStep(claimed.data, deadline);
      const saved = await scope.update("jobs", outcome?.requeue ? { status: "queued", attempts: Math.max(0, claimed.data.attempts - 1), locked_until: null, run_after: new Date(Date.now() + (outcome.delaySeconds ?? 0) * 1000).toISOString() } : { status: "done", locked_until: null, last_error: null }).eq("id", row.id).eq("status", "running");
      if (saved.error) throw new Error("Studio queue checkpoint failed");
    } catch (error) {
      await scope.update("jobs", { status: "failed", locked_until: null, last_error: "studio stage failed; see project" }).eq("id", row.id);
      await failStudioStep(claimed.data, error); return;
    }
  }
}
export function registerStudioJobs() {
  registerJobHandler(STUDIO_STEP, { run: async (job, ctx) => {
    const outcome = await runStudioStep(job, ctx.deadline);
    if (outcome?.requeue) { const { dispatchStudioContinuation } = await import("./wake"); dispatchStudioContinuation(job.family_id, String(job.payload.projectId), String(job.payload.token)); }
    return outcome;
  }, isRetryable: () => false, onGiveUp: failStudioStep });
}
