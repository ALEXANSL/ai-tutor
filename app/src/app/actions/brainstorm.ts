"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireParentAccess } from "@/server/auth/guards";
import { addMaterials, change, continueSession, createSession, updateCatalog, deleteSession, finishSession, loadSession, markSeen, pauseSession, planDevelopment, publishBacklog, removeMaterial, runRound, setLibraryAccess } from "@/server/brainstorm/service";
import { advance } from "@/server/jarvis/handoff";
import { libraryEntries } from "@/server/brainstorm/materials";
import { planPrs, reviewPr } from "@/server/brainstorm/pr-review";
import { backlogConfigured, backlogPreview, type BacklogPreview } from "@/server/brainstorm/backlog";
import { excerpt } from "@/lib/brainstorm-search";
import { DEFAULT_ROUNDS, MAX_DECISION_LENGTH, PLAN_ANSWERS, StalePlanError, addDecision, answerPlan, correctDecision, forgetDecision, forgetStatement, withdrawDecision, type BrainstormSession } from "@/lib/brainstorm";
import { recallFor, rememberFor } from "@/server/jarvis/recall";
import { asksWhatWasDecided, type Remembered } from "@/lib/jarvis-remember";
import type { RecallChoice } from "@/lib/jarvis-recall";
import { linkRoom } from "@/server/jarvis/case";
import { deleteHandoffs } from "@/server/jarvis/handoff";
import { MAX_IDEA_LENGTH, addIdea, updateIdea } from "@/lib/deferred-ideas";
import { MAX_ATTACHMENTS, findLibrary, materialRequestSchema, type LibraryEntry, type MaterialRequest } from "@/lib/brainstorm-materials";

export type BrainstormResult = { status: "ok"; session: BrainstormSession } | { status: "error"; message: string };
export type CreateState = { status: "idle" | "error"; message?: string } | { status: "choose"; question: string; choices: RecallChoice[] } | { status: "remembered"; question: string; found: Remembered[] };

const id = z.string().uuid();
const fail = (e: unknown): BrainstormResult => ({ status: "error", message: e instanceof Error ? e.message : "Дію не виконано. Спробуй ще раз." });

/** D-152: a new brainstorm; the session page starts the rounds. */
export async function createBrainstormAction(_: CreateState, form: FormData): Promise<CreateState> {
  const { familyId } = await requireParentAccess();
  const question = String(form.get("question") ?? "").trim();
  if (question.length < 5) return { status: "error", message: "Напиши питання або ідею (хоча б кілька слів)." };
  if (question.length > 8000) return { status: "error", message: "Питання задовге: до 8000 символів." };
  let sessionId: string;
  const from = String(form.get("from") ?? "");
  let basedOn = id.safeParse(from).success ? from : undefined;
  const materials = parseMaterials(String(form.get("materials") ?? "[]"));
  if (!materials) return { status: "error", message: "Список матеріалів пошкоджено. Онови сторінку й додай файли ще раз." };
  // JARVIS M1: before anything is paid for, find what this message goes on with.
  let note: string | undefined;
  // «Що ми вже вирішили?» needs memory, not a paid round.
  if (form.get("remember") === "on" && asksWhatWasDecided(question)) {
    const found = await rememberFor(familyId, question).catch(() => null);
    if (!found) return { status: "error", message: "Не вдалося прочитати попередні розмови. Спробуй ще раз." };
    return { status: "remembered", question, found: found.map(f => ({ ...f, text: excerpt(f.text, "", 400) })) };
  }
  if (form.get("recall") === "on" && !basedOn && form.get("private") !== "on") {
    const found = await recallFor(familyId, question).catch(() => null);
    if (found?.kind === "choose") return { status: "choose", question, choices: found.choices.map(c => ({ ...c, gist: excerpt(c.gist, "", 110) })) };
    if (found?.kind === "one") basedOn = found.id;
    if (!found) note = "Не вдалося перевірити попередні розмови, тож ця почалась окремо. Під’єднати можна в пам’яті розмови.";
    else if (found.kind === "none" && found.asked) note = "Не знайшов попередньої розмови про це, тож починаю нову. Під’єднати іншу можна в пам’яті розмови.";
  }
  try { sessionId = (await createSession(familyId, question, Number(form.get("rounds") ?? DEFAULT_ROUNDS), basedOn, { materials, library: form.get("library") === "on", private: form.get("private") === "on", note })).id; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося створити сесію." }; }
  redirect(`/parent/brainstorm/${sessionId}`);
}

/** The same discussion started from a voice talk: the parent heard the price and said «так». No page change. */
export async function discussFromVoice(text: string, rounds: number): Promise<{ ok: boolean; message: string }> {
  const { familyId } = await requireParentAccess();
  const question = z.string().trim().min(5).max(8000).safeParse(text);
  if (!question.success) return { ok: false, message: "Запит має містити від 5 до 8000 символів." };
  try {
    const found = await recallFor(familyId, question.data).catch(() => null);
    await createSession(familyId, question.data, rounds, found?.kind === "one" ? found.id : undefined, { materials: [], library: true, private: false });
    return { ok: true, message: "Передала. Результат з’явиться в обговореннях. Про що ще поговоримо?" };
  } catch { return { ok: false, message: "Не вдалося передати запит." }; }
}

export async function runBrainstormRoundAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await runRound(familyId, sessionId) }; } catch (e) { return fail(e); }
}

export async function continueBrainstormAction(sessionId: string, comment: string, rounds: number, hypotheses = false): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  if (comment.length > 8000) return { status: "error", message: "Коментар задовгий: до 8000 символів." };
  try { return { status: "ok", session: await continueSession(familyId, sessionId, comment, rounds, hypotheses === true) }; } catch (e) { return fail(e); }
}

export async function finishBrainstormAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await finishSession(familyId, sessionId) }; } catch (e) { return fail(e); }
}

/** The room was opened: it leaves «Чекає на тебе». */
export async function seenBrainstormAction(sessionId: string): Promise<void> {
  const { familyId } = await requireParentAccess();
  if (id.safeParse(sessionId).success) await markSeen(familyId, sessionId);
}

export async function pauseBrainstormAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await pauseSession(familyId, sessionId) }; } catch (e) { return fail(e); }
}

export async function deleteBrainstormAction(sessionId: string): Promise<void> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return;
  const s = await loadSession(familyId, sessionId);
  if (s) await deleteHandoffs(familyId, s);
  await deleteSession(familyId, sessionId);
  redirect("/parent/brainstorm");
}

/** `stale`: what is on the screen is out of date and must be read again. */
export type DecisionResult = { status: "ok" } | { status: "error"; message: string; stale?: boolean };
const decisionSchema = z.strictObject({ id, text: z.string().trim().min(3).max(MAX_DECISION_LENGTH), from: z.string().regex(/^[\w-]{1,128}$/).optional() });

/** JARVIS M2: the parent records a decision. It starts nothing: no AI call, task, publication or payment. */
export async function recordDecisionAction(sessionId: string, input: { id: string; text: string; from?: string }): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const decision = decisionSchema.safeParse(input);
  if (!id.safeParse(sessionId).success || !decision.success) return { status: "error", message: `Напиши рішення: від 3 до ${MAX_DECISION_LENGTH} символів.` };
  try { await change(familyId, sessionId, s => addDecision(s, decision.data, new Date().toISOString())); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Рішення не записано. Спробуй ще раз." }; }
}

export async function withdrawDecisionAction(sessionId: string, decisionId: string): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success || !id.safeParse(decisionId).success) return { status: "error", message: "Невідоме рішення." };
  try { await change(familyId, sessionId, s => withdrawDecision(s, decisionId, new Date().toISOString())); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Рішення не скасовано. Спробуй ще раз." }; }
}

/** JARVIS M2: a new wording of the parent's own decision replaces the old one. */
export async function correctDecisionAction(sessionId: string, input: { id: string; text: string; seen: number }): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const next = z.strictObject({ id, text: decisionSchema.shape.text, seen: z.number().int().positive() }).safeParse(input);
  if (!id.safeParse(sessionId).success || !next.success) return { status: "error", message: `Напиши рішення: від 3 до ${MAX_DECISION_LENGTH} символів.` };
  const { id: decisionId, text, seen } = next.data;
  try { await change(familyId, sessionId, s => correctDecision(s, decisionId, text, seen, new Date().toISOString())); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося зберегти. Спробуй ще раз.", ...(e instanceof StalePlanError ? { stale: true } : {}) }; }
}

const forgetSchema = z.union([z.strictObject({ decision: id }), z.strictObject({ text: z.string().trim().min(1).max(20_000) })]);

/** JARVIS M2 «Забути»: out of the case memory, the search and what later discussions get. The transcript itself stays. */
export async function forgetAction(sessionId: string, input: z.input<typeof forgetSchema>): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const what = forgetSchema.safeParse(input);
  if (!id.safeParse(sessionId).success || !what.success) return { status: "error", message: "Невідомий запис." };
  const { data } = what;
  try { await change(familyId, sessionId, s => ("decision" in data ? forgetDecision(s, data.decision) : forgetStatement(s, data.text))); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося забути. Спробуй ще раз." }; }
}

const planAnswerSchema = z.strictObject({
  plan: z.iso.datetime(), seen: z.enum(["pending", ...PLAN_ANSWERS]), status: z.enum(PLAN_ANSWERS), remark: z.string().trim().max(MAX_DECISION_LENGTH).optional(),
});

/** JARVIS M2: the parent answers one exact version of the plan. An approval hands the tasks over; it publishes and pays for nothing. */
export async function answerPlanAction(sessionId: string, input: z.input<typeof planAnswerSchema>): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const answer = planAnswerSchema.safeParse(input);
  if (!id.safeParse(sessionId).success || !answer.success) return { status: "error", message: "Не вдалося розпізнати відповідь. Онови сторінку." };
  try { await change(familyId, sessionId, s => answerPlan(s, answer.data, new Date().toISOString())); await moveOn(familyId, sessionId); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Відповідь не записано. Спробуй ще раз.", ...(e instanceof StalePlanError ? { stale: true } : {}) }; }
}

/** JARVIS M2: join a discussion to an earlier one, or make it a case of its own (`null`). */
export async function linkDiscussionAction(sessionId: string, earlierId: string | null): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success || !id.nullable().safeParse(earlierId).success) return { status: "error", message: "Невідоме обговорення." };
  try { await change(familyId, sessionId, s => linkRoom(s, earlierId, x => loadSession(familyId, x))); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося зберегти. Спробуй ще раз." }; }
}

/** JARVIS M2: a private discussion stays outside the memory until the parent switches it back. */
export async function setPrivateAction(sessionId: string, on: boolean): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success || typeof on !== "boolean") return { status: "error", message: "Невідоме обговорення." };
  try { await change(familyId, sessionId, s => ({ ...s, private: on || undefined })); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося зберегти. Спробуй ще раз." }; }
}

const ideaSchema = z.strictObject({ id, text: z.string().trim().min(3).max(MAX_IDEA_LENGTH), reason: z.string().trim().max(MAX_IDEA_LENGTH).optional(), due: z.iso.date(), after: z.literal("plan").optional() });

/** JARVIS M2: put an idea off until a day. It only shows up again; nothing is started or sent. */
export async function addIdeaAction(sessionId: string, input: z.input<typeof ideaSchema>): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const idea = ideaSchema.safeParse(input);
  if (!id.safeParse(sessionId).success || !idea.success) return { status: "error", message: "Напиши ідею й вибери день." };
  try { await change(familyId, sessionId, s => addIdea(s, idea.data, new Date().toISOString())); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Ідею не записано. Спробуй ще раз." }; }
}

/** With `due` the reminder moves; without it the idea is closed. */
export async function updateIdeaAction(sessionId: string, ideaId: string, due?: string): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success || !id.safeParse(ideaId).success || !z.iso.date().optional().safeParse(due).success) return { status: "error", message: "Невідома ідея." };
  try { await change(familyId, sessionId, s => updateIdea(s, ideaId, due, new Date().toISOString())); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося зберегти. Спробуй ще раз." }; }
}

/** The plan or answer is saved either way; the next check hands over what could not move now. */
const moveOn = (familyId: string, sessionId: string) => advance(familyId, sessionId).catch(e => { console.error("tasks not handed over", e); });
async function planned(familyId: string, sessionId: string) {
  const s = await planDevelopment(familyId, sessionId);
  await moveOn(familyId, sessionId);
  return (await loadSession(familyId, sessionId).catch(() => null)) ?? s;
}

/** D-167: «Почати розробку» — Claude and Codex agree who builds what. */
export async function planDevelopmentAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await planned(familyId, sessionId) }; } catch (e) { return fail(e); }
}

/** D-168: rename, file under a topic, archive or restore a discussion. */
export async function updateBrainstormCatalogAction(sessionId: string, change: { title?: string; topic?: string; archived?: boolean }): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  if (change.title !== undefined && change.title.length > 200) return { status: "error", message: "Назва задовга." };
  try { return { status: "ok", session: await updateCatalog(familyId, sessionId, change) }; } catch (e) { return fail(e); }
}

const materialsSchema = z.array(materialRequestSchema).max(MAX_ATTACHMENTS);
function parseMaterials(raw: string): MaterialRequest[] | null {
  try { const r = materialsSchema.safeParse(JSON.parse(raw)); return r.success ? r.data : null; } catch { return null; }
}

/** D-177: Alex's files and library items for the AIs to read. */
export async function addBrainstormMaterialsAction(sessionId: string, materials: MaterialRequest[]): Promise<BrainstormResult & { errors?: string[] }> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  const parsed = materialsSchema.safeParse(materials);
  if (!parsed.success || !parsed.data.length) return { status: "error", message: "Немає що додати." };
  try { const r = await addMaterials(familyId, sessionId, parsed.data); return { status: "ok", session: r.session, errors: r.errors }; } catch (e) { return fail(e); }
}

export async function removeBrainstormMaterialAction(sessionId: string, attachmentId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success || !id.safeParse(attachmentId).success) return { status: "error", message: "Невідомий матеріал." };
  try { return { status: "ok", session: await removeMaterial(familyId, sessionId, attachmentId) }; } catch (e) { return fail(e); }
}

export async function setBrainstormLibraryAction(sessionId: string, on: boolean): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await setLibraryAccess(familyId, sessionId, on) }; } catch (e) { return fail(e); }
}

/** Search the app's library (lessons, presentations, videos, audio, books) by title, subject or topic. */
export async function searchBrainstormLibraryAction(q: string): Promise<{ status: "ok"; items: LibraryEntry[] } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  try { return { status: "ok", items: findLibrary(await libraryEntries(familyId), q.slice(0, 200), 15) }; }
  catch { return { status: "error", message: "Не вдалося прочитати бібліотеку. Спробуй ще раз." }; }
}

/** D-177: exactly what would go to GitHub (tasks only), before Alex confirms. */
export async function backlogPreviewAction(sessionId: string): Promise<{ status: "ok"; preview: BacklogPreview; configured: boolean } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try {
    const s = await loadSession(familyId, sessionId);
    if (!s) return { status: "error", message: "Сесію не знайдено." };
    return { status: "ok", preview: await backlogPreview(familyId, s), configured: backlogConfigured() };
  } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося підготувати беклог." }; }
}

export async function publishBacklogAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await publishBacklog(familyId, sessionId) }; } catch (e) { return fail(e); }
}

/** D-178: open PRs of this plan, with their cross-review state. */
export async function planPrsAction(sessionId: string): Promise<{ status: "ok"; prs: { number: number; title: string; url: string; state: string }[] } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  const s = await loadSession(familyId, sessionId).catch(() => null);
  if (!s) return { status: "error", message: "Сесію не знайдено." };
  try { return { status: "ok", prs: await planPrs(s) }; } catch { return { status: "error", message: "GitHub зараз не відповідає. Спробуй за хвилину." }; }
}

/** D-178: Claude, ChatGPT and Gemini review one PR now (the same check the GitHub Action starts). */
export async function reviewPrAction(sessionId: string, pr: number): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success || !Number.isInteger(pr) || pr <= 0) return { status: "error", message: "Невідомий PR." };
  try {
    const r = await reviewPr(pr, { familyId });
    if (r.status === "skip") return { status: "error", message: `Перевірку не запущено: ${r.reason}.` };
    const s = await loadSession(familyId, sessionId);
    return s ? { status: "ok", session: s } : { status: "error", message: "Сесію не знайдено." };
  } catch (e) { return fail(e); }
}

export async function setAutoReviewAction(sessionId: string, on: boolean): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await change(familyId, sessionId, s => (s.devPlan ? { ...s, devPlan: { ...s.devPlan, autoReview: on } } : s)) }; } catch (e) { return fail(e); }
}
