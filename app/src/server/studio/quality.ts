import "server-only";
import { leftForAlex, needsFix, type QualitySettings, type QualityReview, type StoredResearch } from "@/lib/quality";
import { PLAN_REVIEW_ROUNDS, studioPlanNeedsApproval, type StudioProject } from "@/lib/studio";
import { researchBrief } from "@/server/quality/research";
import { reviewOutput } from "@/server/quality/review";
import { saveStudioProject } from "./store";
import { mergePlanNotes, readPlanNotes, removePlanNotes } from "./plan-notes";

/**
 * D-175 (Alex 2026-12-08: courses must not be generic filler): before the Майстерня plans a course
 * (or a single lesson) the researcher analyses the request and searches the web; once the plan is
 * complete an independent reviewer checks it against the request, Alex's rules and the research,
 * with the "no generic filler" bar. D-264 (Alex 2026-12-29: "the team works until the course is
 * ready"): a course plan that waits for his approval is fixed and reviewed again until no serious
 * remark is left (at most PLAN_REVIEW_ROUNDS reviews in one go, within the budget). A single lesson
 * keeps one fix round and goes on (set-and-forget). Each call is its own background
 * step, so a worker never waits for two models. Failures never stop the project.
 */
const RESERVE_USD = 0.6;

/** Extra bar for the plan reviewer: concrete, deep lessons, not a list of generic headings. */
export const PLAN_REVIEW_NOTE = [
  "Перевір ПЛАН курсу (ще без уроків) на загальники: кожен урок має конкретну мету (що учень зможе зробити), конкретні підтеми, а не загальні слова;",
  "з назв і цілей видно реальні приклади, факти, явища, постаті чи задачі, які будуть показані, і що можна показати на картинках, картах чи схемах;",
  "уроки йдуть від простого до складного, без повторів і без «води»; виконано всі must із дослідження й побажання автора (кількість уроків, вік, тривалість).",
  "Загальний, розмитий чи шаблонний урок, який можна знайти будь-де, — major; невиконане побажання — major або critical.",
  "Матеріал автора (material) — повний текст, на якому стоїть план; він важливіший за brief. Якщо brief каже, що частини матеріалу немає, а в material вона є, вір material.",
  "Теми плану — короткі описи. Повні запити, шаблони й списки з material сценарист отримає сам, тож достатньо, що тема правильно називає їх (наприклад «Запит 2 з матеріалу»); не вимагай переписувати їх у план дослівно й не вважай це невиконанням.",
  "Не вигадуй нових вимог від раунду до раунду: перевір, чи виправлено попередні зауваження (previousRemarks), і додай лише справжні проблеми.",
].join(" ");
/** Alex 2026-12-29: adult modules are not cut to 20 minutes. */
export const ADULT_LENGTH_NOTE = "Довжина модуля для дорослих — 20–28 хвилин за змістом, навіть якщо в побажаннях чи матеріалі записано 20 (пізніше рішення Алекса: нічого не скорочувати). Поділ хвилин у матеріалі — орієнтир порядку, а не межа.";

/** D-264: extra rules of the planner: how to write topics and how to fix a reviewed plan. */
export const PLAN_AUTHOR_RULES = [
  "Правила плану: кожна тема (topics) — одне закінчене коротке речення до 200 символів. Не розривай думку на дві теми й не обрізай її.",
  "Довгі запити, шаблони, списки перевірки й код не копіюй у план: назви їх («Запит 2 з матеріалу: чесні тексти»). Сценарист отримає повний матеріал і покаже їх дослівно. Не називай дослівним те, чого в матеріалі немає.",
  "Якщо є previousPlan, виправляй саме його: виконай усі reviewerFixes і parentPlanNotes, а те, до чого зауважень немає, збережи. parentPlanNotes — зауваження Алекса, вони важливіші за request і reviewerFixes.",
].join(" ");

function planOutput(project: StudioProject) {
  const plan = project.plan!;
  return { title: plan.title, overview: plan.overview, objectives: plan.objectives, prerequisites: plan.prerequisites, limitations: plan.limitations,
    lessons: plan.lessons.map((lesson, index) => ({ lesson: index + 1, title: lesson.title, goal: lesson.goal, topics: lesson.topics ?? [] })) };
}

function fixesText(issues: QualityReview["issues"], report = "") {
  return issues.slice(0, 20).map(issue => `${issue.where}: ${issue.problem} → ${issue.fix}`).join("\n") || report;
}

const serious = (review: QualityReview) => review.issues.filter(issue => issue.severity !== "minor");

/** D-264: the parent sends the plan back: its open remarks and his own comment go to the planner. */
export function planRevision(project: StudioProject, comment: string, noted = false): Partial<StudioProject> {
  const last = project.planReview?.at(-1);
  const remarks = last ? fixesText(last.forAlex, last.verdict === "fix" ? last.report : "") : "";
  const note = comment.trim();
  if (!project.plan || (!remarks && !note && !noted)) throw new Error("Напиши, що змінити в плані.");
  return {
    plan: null, planPrevious: project.plan, planFixes: remarks, planNotes: note ? [...(project.planNotes ?? []), note].slice(-20) : project.planNotes,
    planRoundsFrom: project.planReview?.length ?? 0, planReviewDue: false, planReviewErrors: undefined, state: "planning", phase: "plan", cursor: 0,
  };
}

/** D-264: a finished plan goes back to the team when remarks came while it was being checked. */
export async function reviseByWaitingNotes(familyId: string, id: string, project: StudioProject): Promise<boolean> {
  const waiting = await readPlanNotes(familyId, id).catch(() => []);
  if (!waiting.length || project.state !== "plan_ready") return false;
  await saveStudioProject(familyId, id, project, planRevision({ ...project, planNotes: mergePlanNotes(project.planNotes, waiting) }, "", true));
  if (!await removePlanNotes(familyId, waiting)) throw new Error("STUDIO-PLAN-NOTES-CLEANUP");
  return true;
}

export async function runStudioQualityStep(familyId: string, id: string, project: StudioProject, quality: QualitySettings): Promise<{ requeue: true; delaySeconds?: number } | null> {
  const room = project.request.budgetUsd - project.spentUsd - project.heldUsd >= RESERVE_USD;
  // D-200: adult courses are researched and reviewed for adult learners (and in English for the English version).
  const audience = project.request.audience === "adult" ? `дорослі слухачі${project.request.language === "en" ? ", міжнародна англомовна аудиторія; курс англійською" : ""}` : `${project.request.age} років`;
  const adult = project.request.audience === "adult";
  const kind = adult ? "adult_course" as const : project.request.lessonCount > 1 ? "course" as const : "lesson" as const;

  // Switched off: no step at all (the project plans exactly as before).
  if (!project.plan && !project.research && quality.research) {
    let research: StoredResearch | { skipped: string } = { skipped: "budget" };
    if (room) {
      research = await researchBrief(familyId, {
        kind, title: project.request.title, notes: project.request.idea, audience, subject: project.subjectName,
        material: { lessonCount: project.request.lessonCount, minutesPerLesson: project.request.minutes, baseLesson: project.baseTitle, ownText: project.request.sourceText.slice(0, 40000), sourceNotes: project.sourceNotes.slice(0, 20) },
        ref: { table: "jobs", id },
      }).catch((error: Error) => { console.error("studio research failed", error.message); return { skipped: "error" }; });
    }
    const cost = "costUsd" in research ? research.costUsd : 0;
    await saveStudioProject(familyId, id, project, { research, spentUsd: project.spentUsd + cost,
      ...("model" in research ? { models: [...project.models, { role: "quality.research", model: research.model, costUsd: cost }] } : {}) });
    return { requeue: true };
  }

  // D-264: remarks the parent wrote while the team was busy with the plan reach the next planner or reviewer call.
  if (studioPlanNeedsApproval(project.request)) {
    const fresh = await readPlanNotes(familyId, id).catch(() => []);
    if (fresh.length) {
      const planNotes = mergePlanNotes(project.planNotes, fresh);
      // A remark may affect earlier batches, not only the next one. Revisit them even when
      // independent plan review is off. The planner still gets the existing draft as context.
      let changes: Partial<StudioProject> = { planNotes };
      if (project.planReviewDue && project.plan) {
        changes = planRevision({ ...project, planNotes }, "", true);
      } else if (project.plan?.lessons.length) {
        const previous = project.planPrevious;
        // Preserve the old version's not-yet-revised modules and the current reviewer fixes.
        const planPrevious = previous ? { ...project.plan, lessons: [
          ...project.plan.lessons, ...previous.lessons.slice(project.plan.lessons.length),
        ] } : project.plan;
        changes = { ...changes, plan: null, planPrevious, state: "planning", phase: "plan", cursor: 0,
          planRoundsFrom: project.planReview?.length ?? 0, planReviewErrors: undefined };
      }
      await saveStudioProject(familyId, id, project, changes);
      if (!await removePlanNotes(familyId, fresh)) throw new Error("STUDIO-PLAN-NOTES-CLEANUP");
      // The caller holds the older revision, so the work goes on in the next step.
      return { requeue: true };
    }
  }

  if (project.planReviewDue && project.plan) {
    // Only a plan that waits for the parent loops until it is clean; a single lesson keeps one fix round.
    const gate = studioPlanNeedsApproval(project.request);
    const rounds = project.planReview ?? [];
    const go = project.autonomous && !gate ? { state: "generating" as const, phase: "author" as const, cursor: 0 } : { state: "plan_ready" as const };
    if (!room) {
      const saved = await saveStudioProject(familyId, id, project, { planReviewDue: false, ...go });
      if (gate) await reviseByWaitingNotes(familyId, id, saved);
      return { requeue: true };
    }
    const last = rounds.at(-1);
    let checked: Awaited<ReturnType<typeof reviewOutput>> | null = null;
    try {
      checked = await reviewOutput(familyId, {
        kind, title: project.request.title, audience,
        notes: [project.request.idea, ...(project.planNotes?.length ? [`Зауваження Алекса до плану (найвищий пріоритет, важливіші за попередній текст):\n${project.planNotes.join("\n")}`] : []),
          PLAN_REVIEW_NOTE, ...(adult ? [ADULT_LENGTH_NOTE] : []), ...(last && project.planFixes ? [`previousRemarks:\n${project.planFixes}`] : [])].join("\n\n"),
        material: project.request.sourceText || null,
        brief: project.research && !("skipped" in project.research) ? project.research : null,
        output: planOutput(project), author: "openai", ref: { table: "jobs", id },
      });
    } catch (error) { console.error("studio plan review failed", (error as Error).message); }
    if (!checked && gate && (project.planReviewErrors ?? 0) < 2) {
      await saveStudioProject(familyId, id, project, { planReviewErrors: (project.planReviewErrors ?? 0) + 1 });
      return { requeue: true, delaySeconds: 60 };
    }
    if (!checked) {
      const saved = await saveStudioProject(familyId, id, project, { planReviewDue: false, ...go });
      if (gate) await reviseByWaitingNotes(familyId, id, saved);
      return { requeue: true };
    }
    const { review, model, costUsd } = checked;
    const round = rounds.length + 1;
    const dirty = needsFix(review);
    const roundsNow = round - (project.planRoundsFrom ?? 0);
    const affordable = project.request.budgetUsd - project.spentUsd - project.heldUsd - costUsd >= RESERVE_USD;
    const fix = dirty && (gate ? roundsNow < PLAN_REVIEW_ROUNDS && affordable : round === 1);
    const entry = { round, verdict: gate ? dirty ? "fix" as const : "pass" as const : review.verdict, scores: review.scores, report: review.report, issues: review.issues.length,
      forAlex: fix ? [] : gate ? serious(review) : leftForAlex(review), model };
    const saved = await saveStudioProject(familyId, id, project, {
      planReviewDue: false, planReviewErrors: undefined, planReview: [...rounds, entry], spentUsd: project.spentUsd + costUsd,
      models: [...project.models, { role: "quality.review", model, costUsd }],
      // The planner fixes the reviewed version (planPrevious), it does not start from nothing.
      ...(fix ? { plan: null, planPrevious: project.plan, planFixes: fixesText(gate ? review.issues : serious(review), review.report), state: "planning" as const } : go),
    });
    // A remark written during this very review sends the plan back too.
    if (gate && !fix) await reviseByWaitingNotes(familyId, id, saved);
    return { requeue: true };
  }
  return null;
}
