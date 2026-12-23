import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { getMathCourseV2LessonView } from "@/server/lessons/mathCourseV2View";
import { MATH_PROBLEMS_MAX } from "@/lib/math-deck";

/** D-159: what a problem-solving deck is built from — the textbook conditions and the package's
 * verified solutions (course_v2_exercise_solutions, read on the server only), plus the lesson's
 * theory for the reminder slides. The textbook figures of the chosen problems can be shown on slides. */
export interface MathProblemsSource { text: string; numbers: string[]; missing: string[]; figures: Record<string, { path: string; alt: string }> }

interface ExerciseRow { id: string; original_number: string; display_md: string; asset_ids: string[]; lesson_id: string | null; has_source_issue: boolean }
interface SolutionRow { exercise_id: string; hint: string; parts: { label: string; steps_md: string[]; answer_md: string; equations_latex?: string[] }[] }

const byNumber = (a: string, b: string) => parseFloat(a) - parseFloat(b) || a.localeCompare(b);

/** The numbers of the lesson's textbook problems, for the parent's form ("Задачі уроку: 104–160"). */
export async function mathLessonProblemNumbers(family: string, lessonId: string) {
  const { data } = await forFamily(family).select("course_v2_exercises", "original_number").eq("lesson_id", lessonId).returns<{ original_number: string }[]>();
  return [...new Set((data ?? []).map(r => r.original_number))].sort(byNumber);
}

export async function mathProblemsSource(family: string, lessonId: string, numbers: string[]): Promise<MathProblemsSource> {
  if (!numbers.length) throw new Error("Вкажи номери задач.");
  if (numbers.length > MATH_PROBLEMS_MAX) throw new Error(`В одній презентації — до ${MATH_PROBLEMS_MAX} задач. Розбий їх на кілька модулів.`);
  const scope = forFamily(family);
  const lesson = await getMathCourseV2LessonView(family, lessonId);
  if (!lesson) throw new Error("Урок математики недоступний.");
  // A problem of the lesson first; a number set as homework from elsewhere in the same book also works.
  const { data: rows, error: exerciseError } = await scope.select("course_v2_exercises", "id, original_number, display_md, asset_ids, lesson_id, has_source_issue")
    .eq("package_id", lesson.packageId).in("original_number", numbers).returns<ExerciseRow[]>();
  if (exerciseError) throw new Error("Не вдалося прочитати умови задач. Спробуй ще раз.");
  const chosen = numbers.flatMap(n => {
    const all = (rows ?? []).filter(r => r.original_number === n);
    const own = all.find(r => r.lesson_id === lessonId) ?? all[0];
    return own ? [own] : [];
  });
  const missing = numbers.filter(n => !chosen.some(r => r.original_number === n));
  if (missing.length) throw new Error(`Не знайдено задачі № ${missing.join(", ")}. Перевір номери, щоб жоден розбір не загубився.`);
  const { data: solutions, error: solutionError } = await createServiceClient().from("course_v2_exercise_solutions").select("exercise_id, hint, parts")
    .in("exercise_id", chosen.map(r => r.id)).returns<SolutionRow[]>();
  if (solutionError) throw new Error("Не вдалося прочитати розв’язання задач. Спробуй ще раз.");
  const keys = [...new Set(chosen.flatMap(r => r.asset_ids ?? []))];
  const { data: assets } = keys.length
    ? await scope.select("course_v2_assets", "asset_key, storage_path, alt, is_construction_template").eq("package_id", lesson.packageId).in("asset_key", keys)
      .returns<{ asset_key: string; storage_path: string; alt: string; is_construction_template: boolean }[]>()
    : { data: [] };
  const figures: MathProblemsSource["figures"] = {};
  for (const a of assets ?? []) if (!a.is_construction_template) figures[a.asset_key] = { path: a.storage_path, alt: a.alt };

  const theory = lesson.screens.map(s => `${s.title}\n${s.displayMd}`).join("\n\n").slice(0, 12000);
  const problems = chosen.map(r => {
    const solution = solutions?.find(s => s.exercise_id === r.id);
    const figs = (r.asset_ids ?? []).filter(k => figures[k]).map(k => `figure: "${k}" — ${figures[k]!.alt || "рисунок до задачі"}`);
    if (!solution?.parts?.length || solution.parts.some(p => !p.answer_md?.trim() || !p.steps_md?.some(step => step.trim()))) {
      throw new Error(`Задача № ${r.original_number}: у пакеті немає повного розв’язання з діями та відповіддю. Перевір джерело.`);
    }
    const verified = solution.parts.map(p => [`  Частина «${p.label}»:`, ...p.steps_md.map(step => `   - ${step}`), `   Відповідь: ${p.answer_md}`, ...(p.equations_latex?.length ? [`   LaTeX: ${p.equations_latex.join("; ")}`] : [])].join("\n")).join("\n");
    return [
      `### Задача № ${r.original_number}`,
      `Умова:\n${r.display_md}`,
      ...figs,
      ...(r.has_source_issue ? ["Увага: в умові цієї задачі є відома неточність — сформулюй припущення явно."] : []),
      ...(solution?.hint ? [`Підказка: ${solution.hint}`] : []),
      `Перевірений розв’язок із пакета (опора для фактів і відповідей; оформлення — шкільне, своє):\n${verified}`,
    ].join("\n");
  }).join("\n\n");
  const text = [
    `Тема уроку: ${lesson.title}`,
    `Цілі уроку: ${lesson.objectives.join("; ")}`,
    `Задачі для розбору: № ${chosen.map(r => r.original_number).join(", ")}`,
    problems,
    `## Теорія уроку (для коротких нагадувань перед задачами)\n${theory}`,
  ].join("\n\n");
  return { text, numbers: chosen.map(r => r.original_number), missing, figures };
}

/** D-159: the source of a summary deck — the theory of several adjacent lessons. */
export async function mathSummarySource(family: string, lessonIds: string[]) {
  const parts: string[] = [];
  for (const id of lessonIds) {
    const lesson = await getMathCourseV2LessonView(family, id);
    if (lesson) parts.push(`## ${lesson.title}\nЦілі: ${lesson.objectives.join("; ")}\n${lesson.screens.map(s => `${s.title}\n${s.displayMd}`).join("\n\n").slice(0, 16000)}`);
  }
  if (parts.length < 2) throw new Error("Для підсумку обери щонайменше дві теми.");
  return parts.join("\n\n");
}
