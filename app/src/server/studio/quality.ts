import "server-only";
import { leftForAlex, needsFix, type QualitySettings, type QualityReview, type StoredResearch } from "@/lib/quality";
import { studioPlanNeedsApproval, type StudioProject } from "@/lib/studio";
import { researchBrief } from "@/server/quality/research";
import { reviewOutput } from "@/server/quality/review";
import { saveStudioProject } from "./store";

/**
 * D-175 (Alex 2026-12-08: courses must not be generic filler): before the Майстерня plans a course
 * (or a single lesson) the researcher analyses the request and searches the web; once the plan is
 * complete an independent reviewer checks it against the request, Alex's rules and the research,
 * with the "no generic filler" bar. One fix round re-plans with the reviewer's fixes; after that
 * the work goes on (set-and-forget) and Alex sees only what is left. Each call is its own background
 * step, so a worker never waits for two models. Failures never stop the project.
 */
const RESERVE_USD = 0.6;

/** Extra bar for the plan reviewer: concrete, deep lessons, not a list of generic headings. */
export const PLAN_REVIEW_NOTE = [
  "Перевір ПЛАН курсу (ще без уроків) на загальники: кожен урок має конкретну мету (що учень зможе зробити), конкретні підтеми, а не загальні слова;",
  "з назв і цілей видно реальні приклади, факти, явища, постаті чи задачі, які будуть показані, і що можна показати на картинках, картах чи схемах;",
  "уроки йдуть від простого до складного, без повторів і без «води»; виконано всі must із дослідження й побажання автора (кількість уроків, вік, тривалість).",
  "Загальний, розмитий чи шаблонний урок, який можна знайти будь-де, — major; невиконане побажання — major або critical.",
].join(" ");

function planOutput(project: StudioProject) {
  const plan = project.plan!;
  return { title: plan.title, overview: plan.overview, objectives: plan.objectives, prerequisites: plan.prerequisites, limitations: plan.limitations,
    lessons: plan.lessons.map((lesson, index) => ({ lesson: index + 1, title: lesson.title, goal: lesson.goal, topics: lesson.topics ?? [] })) };
}

function fixesText(review: QualityReview) {
  return review.issues.filter(issue => issue.severity !== "minor").slice(0, 20)
    .map(issue => `${issue.where}: ${issue.problem} → ${issue.fix}`).join("\n");
}

export async function runStudioQualityStep(familyId: string, id: string, project: StudioProject, quality: QualitySettings): Promise<{ requeue: true; delaySeconds?: number } | null> {
  const room = project.request.budgetUsd - project.spentUsd - project.heldUsd >= RESERVE_USD;
  // D-200: adult courses are researched and reviewed for adult learners (and in English for the English version).
  const audience = project.request.audience === "adult" ? `дорослі слухачі${project.request.language === "en" ? ", міжнародна англомовна аудиторія; курс англійською" : ""}` : `${project.request.age} років`;
  const kind = project.request.lessonCount > 1 ? "course" as const : "lesson" as const;

  // Switched off: no step at all (the project plans exactly as before).
  if (!project.plan && !project.research && quality.research) {
    let research: StoredResearch | { skipped: string } = { skipped: "budget" };
    if (room) {
      research = await researchBrief(familyId, {
        kind, title: project.request.title, notes: project.request.idea, audience, subject: project.subjectName,
        material: { lessonCount: project.request.lessonCount, minutesPerLesson: project.request.minutes, baseLesson: project.baseTitle, ownText: project.request.sourceText.slice(0, 6000), sourceNotes: project.sourceNotes.slice(0, 20) },
        ref: { table: "jobs", id },
      }).catch((error: Error) => { console.error("studio research failed", error.message); return { skipped: "error" }; });
    }
    const cost = "costUsd" in research ? research.costUsd : 0;
    await saveStudioProject(familyId, id, project, { research, spentUsd: project.spentUsd + cost,
      ...("model" in research ? { models: [...project.models, { role: "quality.research", model: research.model, costUsd: cost }] } : {}) });
    return { requeue: true };
  }

  if (project.planReviewDue && project.plan) {
    const rounds = project.planReview ?? [];
    const go = project.autonomous && !studioPlanNeedsApproval(project.request) ? { state: "generating" as const, phase: "author" as const, cursor: 0 } : { state: "plan_ready" as const };
    if (!room) {
      await saveStudioProject(familyId, id, project, { planReviewDue: false, ...go });
      return { requeue: true };
    }
    let checked: Awaited<ReturnType<typeof reviewOutput>> | null = null;
    try {
      checked = await reviewOutput(familyId, {
        kind, title: project.request.title, notes: `${project.request.idea}\n\n${PLAN_REVIEW_NOTE}`, audience,
        brief: project.research && !("skipped" in project.research) ? project.research : null,
        output: planOutput(project), author: "openai", ref: { table: "jobs", id },
      });
    } catch (error) { console.error("studio plan review failed", (error as Error).message); }
    if (!checked) {
      await saveStudioProject(familyId, id, project, { planReviewDue: false, ...go });
      return { requeue: true };
    }
    const { review, model, costUsd } = checked;
    const round = rounds.length + 1;
    const fix = needsFix(review) && round === 1;
    const entry = { round, verdict: review.verdict, scores: review.scores, report: review.report, issues: review.issues.length, forAlex: fix ? [] : leftForAlex(review), model };
    await saveStudioProject(familyId, id, project, {
      planReviewDue: false, planReview: [...rounds, entry], spentUsd: project.spentUsd + costUsd,
      models: [...project.models, { role: "quality.review", model, costUsd }],
      // One re-plan with the reviewer's fixes; the second verdict only informs Alex.
      ...(fix ? { plan: null, planFixes: fixesText(review), state: "planning" as const } : go),
    });
    return { requeue: true };
  }
  return null;
}
