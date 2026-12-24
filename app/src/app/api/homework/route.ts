import { after, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { requireLessonAccess } from "@/server/auth/guards";
import { voiceActor } from "@/server/voice/service";
import { sameOrigin } from "@/server/voice/http";
import { HOMEWORK_HELP, homeworkFormatSchema, homeworkIntentSchema, homeworkView } from "@/lib/homework";
import { exerciseSource, MISSING_CONDITION } from "@/lib/homework-condition";
import { homeworkSource } from "@/server/homework/source";
import { homeworkUploads, MAX_HOMEWORK_UPLOAD } from "@/server/homework/uploads";
import { schoolAssignment, schoolAssignmentPrompt, attachSchoolWork } from "@/server/eschool/homework";
import { beginHomework, recoverHomework, runHomework } from "@/server/homework/service";
import { readHomework } from "@/server/homework/store";
import { openSteps } from "@/lib/lesson-hub/rules";
import { homeworkGate } from "@/server/lesson-hub/rules";
export const maxDuration = 300;
export const dynamic = "force-dynamic";
const command = z.object({ id: z.string().uuid(), requestId: z.string().uuid(), revision: z.number().int().min(0), question: z.string().trim().min(1).max(20000), intent: homeworkIntentSchema.default("make"), format: homeworkFormatSchema, pages: z.array(z.number().int().min(1).max(10000)).max(2), target: z.unknown(), assignmentId: z.string().uuid().optional() }).strict();
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ message: "Онови сторінку перед запитом." }, { status: 403 });
  const { ctx, familyId } = await requireLessonAccess();
  try {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_HOMEWORK_UPLOAD + 150000) throw new Error("Файли завеликі. Загальний розмір — до 3 МБ.");
    const form = await request.formData();
    const value = command.parse(JSON.parse(String(form.get("command"))));
    if (!HOMEWORK_HELP && value.intent !== "make") throw new Error("Пояснення перед роботою ще не ввімкнено.");
    const actor = await voiceActor(familyId);
    const source = await homeworkSource(familyId, actor.child.id, value.target);
    if (value.pages.some(page => !source.pages.includes(page))) throw new Error("Вибрана сторінка недоступна в підручнику цього уроку.");
    const existing = await readHomework(familyId, actor.child.id, value.id);
    // A repeat of an accepted request is answered below, whatever the rules say now.
    if (value.intent === "make" && !existing?.turns.some(turn => turn.requestId === value.requestId)) {
      const steps = openSteps(await homeworkGate(familyId, ctx.appUserId, { subjectId: source.resolved.subjectId!, topicId: source.resolved.topicId! }), existing);
      if (steps.length) throw new Error(`Перед готовою роботою ще треба: ${steps.map(step => step.text.toLowerCase()).join("; ")}.`);
    }
    const assignmentId = value.assignmentId ?? existing?.assignmentId;
    let condition = value.question, assignmentText: string | undefined;
    if (assignmentId) {
      value.assignmentId = assignmentId;
      const assignment = await schoolAssignment(familyId, actor.child.id, assignmentId, source.resolved.subjectId);
      // A started work keeps its own condition even when the school has changed it since.
      assignmentText = existing?.assignmentText ?? assignment.source.text;
      const prompt = schoolAssignmentPrompt(assignment, assignmentText);
      source.context += `\nАКТУАЛЬНЕ ЗАВДАННЯ ЗІ ЩОДЕННИКА:\n${prompt}`;
      condition = value.question.replace(prompt.trim(), assignmentText);
    }
    const files = form.getAll("files");
    if (files.some(file => !(file instanceof File))) throw new Error("Неправильне вкладення.");
    if (!existing && !files.length && !value.pages.length) {
      const confirmed = exerciseSource(condition, source);
      if (confirmed.status === "missing") throw new Error(MISSING_CONDITION);
      if (confirmed.status === "pages") value.pages = confirmed.pages;
    }
    const uploads = await homeworkUploads(files as File[]);
    const result = await beginHomework(familyId, actor.child.id, value.id, source, { ...value, assignmentText, files: uploads.names });
    if (result.started) after(async () => {
      if (value.assignmentId) await attachSchoolWork(familyId, actor.child.id, value.assignmentId, value.id, source.target).catch(() => {});
      await runHomework(familyId, actor.child.id, value.id, value.requestId, source, uploads);
    });
    return NextResponse.json(homeworkView(value.id, result.work), { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    unstable_rethrow(error);
    return NextResponse.json({ message: error instanceof z.ZodError ? "Перевір запит, формат і вкладення." : error instanceof Error ? error.message : "Не вдалося надіслати запит. Текст залишився у полі." }, { status: 400 });
  }
}
export async function GET(request: Request) {
  const { familyId } = await requireLessonAccess();
  try {
    const id = z.string().uuid().parse(new URL(request.url).searchParams.get("id"));
    const actor = await voiceActor(familyId); const found = await readHomework(familyId, actor.child.id, id);
    if (!found) return NextResponse.json({ message: "Роботу не знайдено." }, { status: 404 });
    const work = await recoverHomework(familyId, id, found);
    return NextResponse.json(homeworkView(id, work), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { unstable_rethrow(error); return NextResponse.json({ message: "Не вдалося оновити роботу. Спробуй ще раз." }, { status: 400 }); }
}
