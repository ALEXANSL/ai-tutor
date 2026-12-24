import "server-only";
import { createHash } from "node:crypto";
import { currentDecisions, planAnswer, type BrainstormSession, type DevOwner, type DevTask } from "@/lib/brainstorm";
import { redactPublic, taskMarkdown } from "@/lib/brainstorm-materials";
import { changeGrant, grantState, type Grant } from "@/lib/grant";
import { OWNER_NAME, type Handoff, type HandoffPhase, type Handoffs } from "@/lib/handoff";
import { privateWords } from "@/server/brainstorm/backlog";
import { planEvidence, type PlanPr } from "@/server/brainstorm/pr-review";
import { change, loadSession } from "@/server/brainstorm/service";
import { forFamily } from "@/server/db/family-scope";
import { ASSIGNMENT_TYPE, applyAssignment, assignmentStore, readAssignment } from "./assignment";
import { withCase } from "./case";
import { addLesson, rulesFor } from "./lessons";

/**
 * JARVIS M3: tasks of an approved plan are handed to Claude Code or Codex one at a time, with a log of
 * who has what. Nothing here starts an agent: the parent copies the text himself. The only proof of work
 * is a pull request on GitHub, so "handed over" never reads as "started".
 */
type Assignment = Awaited<ReturnType<typeof readAssignment>>;
type Marker = NonNullable<BrainstormSession["handoffs"]>[number];
const ACTIVE = new Set<HandoffPhase>(["delivered", "working", "review"]);
export const WITHDRAWN = "Відкликано власником, зупинку виконавця перевірено";
export class StaleHandoffError extends Error {}
const stale = () => new StaleHandoffError("Стан завдання вже змінився. Перечитай і спробуй ще раз.");

/** The same input gives the same id, so two devices or a retry can never open a second log or record. */
function stableId(...parts: (string | number)[]) {
  const h = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const handoffId = (sessionId: string, plan: string, task: string) => stableId("handoff", sessionId.toLowerCase(), plan, task);
const storeOf = (familyId: string, s: { id: string }, m: { plan: string; task: string }) => assignmentStore(familyId, handoffId(s.id, m.plan, m.task));

function phaseOf(a: Assignment): HandoffPhase {
  const p = a.state.phase;
  // Taken back, but the stop is not confirmed yet: the agent may still be working.
  if (a.state.stopPending) return "working";
  return p === "empty" ? "none" : p === "accepted" || p === "running" ? "working" : p;
}
const lastOf = (a: Assignment, kind: string) => a.events.findLast(e => e.command.kind === kind);

function view(m: Marker, a: Assignment): Handoff {
  const phase = phaseOf(a);
  const revised = lastOf(a, "revise")?.command;
  const remark = revised?.kind === "revise" && revised.reason !== WITHDRAWN && phase !== "verified" ? revised.reason : undefined;
  return { ...m, phase, version: a.version, at: a.events.at(-1)?.at, pr: a.state.pr, remark, ...(phase === "verified" && lastOf(a, "verify")?.actor === "jarvis" ? { byRule: true as const } : {}) };
}

/** Every task of the current plan, and the ones still out under an earlier version of it. */
async function read(familyId: string, s: BrainstormSession): Promise<Handoffs> {
  const plan = s.devPlan?.createdAt;
  const load = (m: Marker) => readAssignment(storeOf(familyId, s, m)).then(a => view(m, a));
  const [current, earlier] = await Promise.all([
    Promise.all((s.devPlan?.tasks ?? []).map(t => load({ plan: plan!, task: t.id, title: t.title, owner: t.owner }))),
    Promise.all((s.handoffs ?? []).filter(m => m.plan !== plan).map(load)),
  ]);
  return { current, earlier: earlier.filter(h => ACTIVE.has(h.phase)) };
}

/** Why this task may not be handed over; checked again on the server at the moment of handing over. */
function blockedBy(s: BrainstormSession, task: DevTask, all: Handoffs) {
  if (s.private) return "Це приватна розмова.";
  if (planAnswer(s)?.status !== "approved") return "План не погоджено.";
  if (all.earlier.length) return "Спершу відклич завдання за попередньою версією плану.";
  const waits = task.dependsOn.filter(id => all.current.find(h => h.task === id)?.phase !== "verified");
  return waits.length ? `Спершу прийми ${waits.join(", ")}.` : undefined;
}

/** Only what the agent needs: goal, limits, decisions in force, the task and how it is accepted. */
function pack(s: BrainstormSession, task: DevTask, decisions: string[], lessons: string[], words: string[], remark?: string) {
  const tag = s.id.slice(0, 8);
  const lines = [
    `Ти — ${OWNER_NAME[task.owner]}. Виконай одне завдання з погодженого плану в репозиторії ALEXANSL/ai-tutor.`, "",
    `Мета плану: ${s.devPlan!.goal}`, `Версія плану: ${s.devPlan!.createdAt}`, "", taskMarkdown(task, tag).trim(), "",
    ...(remark ? ["## Зауваження до попереднього результату", "", remark, ""] : []),
    ...(lessons.length ? ["## Правила з попередніх перевірок", "", ...lessons.map(l => `- ${l}`), ""] : []),
    ...(decisions.length ? ["## Чинні рішення власника", "", ...decisions.map(d => `- ${d}`), ""] : []),
    ...(s.devPlan!.needsAlex.length ? ["## Що залежить від власника", "", ...s.devPlan!.needsAlex.map(d => `- ${d}`), ""] : []),
    "## Межі", "",
    `- Працюй у своїй гілці \`${task.owner}/…\`, один PR з назвою \`[plan ${tag} ${task.id}] …\`. За цією назвою застосунок знайде результат.`,
    "- Не змінюй файли поза полем «Що змінює». Якщо без цього не обійтися, зупинись і поясни в PR.",
    "- Без платних сервісів, нових витрат, секретів і справжніх даних.",
    "- Репозиторій публічний: не переноси рішення й правила власника та цей текст у PR, коміти чи коментарі.",
  ];
  return redactPublic(lines.join("\n"), words).text;
}

/** Call only after requireParentAccess(). Read-only: neither GitHub nor AI is called. */
export async function handoffs(familyId: string, s: BrainstormSession): Promise<Handoffs> {
  if (s.private || !s.devPlan) return { current: [], earlier: [] };
  const all = await read(familyId, s);
  const approved = planAnswer(s)?.status === "approved";
  const out = approved && all.current.some(h => h.phase === "delivered");
  const [words, whole, rules] = out ? await Promise.all([privateWords(familyId), withCase(s, id => loadSession(familyId, id)), rulesFor(familyId)]) : [[], s, () => []];
  const decisions = out ? [...currentDecisions(s).map(d => d.text), ...(whole.earlierDecisions ?? [])] : [];
  return { ...all, current: all.current.map((h, i) => {
    const task = s.devPlan!.tasks[i]!;
    return {
      ...h, blocked: blockedBy(s, task, all),
      ...(approved && h.phase === "delivered" ? { pack: pack(s, task, decisions, rules(task.owner), words, h.remark) } : {}),
    };
  }) };
}

type Seen = { plan: string; task: string; version: number };
const taskText = (t: DevTask) => `${t.id}. ${t.title}\nГотово, коли: ${t.acceptance.join("; ")}`.slice(0, 2000);

/** Hands one task over. Repeating it, also from another device, changes nothing. */
export async function handOver(familyId: string, sessionId: string, seen: Seen) {
  let task: DevTask | undefined;
  // The approval is checked and the handoff noted in one write, so a plan changed meanwhile cannot slip through.
  const s = await change(familyId, sessionId, async cur => {
    if (cur.devPlan?.createdAt !== seen.plan) throw new StaleHandoffError("План уже змінився. Перечитай нову версію.");
    task = cur.devPlan.tasks.find(t => t.id === seen.task);
    if (!task) throw stale();
    const all = await read(familyId, cur);
    const blocked = blockedBy(cur, task, all);
    if (blocked) throw new Error(blocked);
    const marker: Marker = { plan: seen.plan, task: task.id, title: task.title, owner: task.owner };
    const known = cur.handoffs?.some(m => m.plan === marker.plan && m.task === marker.task);
    return known ? cur : { ...cur, handoffs: [...(cur.handoffs ?? []), marker] };
  });
  const store = storeOf(familyId, s, seen), id = handoffId(s.id, seen.plan, seen.task);
  let a = await readAssignment(store);
  if (phaseOf(a) === "delivered") return;
  if (a.version !== seen.version && !(seen.version === 0 && a.version === 1)) throw stale();
  if (!a.version) {
    await applyAssignment(store, "parent", { kind: "create", expected: 0, requestId: stableId(id, "create"), instruction: taskText(task!) });
    a = await readAssignment(store);
  }
  if (phaseOf(a) === "assigned") {
    await applyAssignment(store, "parent", { kind: "deliver", expected: a.version, requestId: stableId(id, "deliver", a.version) });
    a = await readAssignment(store);
  }
  if (phaseOf(a) !== "delivered") throw stale();
}

async function answer(familyId: string, sessionId: string, seen: Seen, from: HandoffPhase[], commands: (a: Assignment) => object[]) {
  const s = await loadSession(familyId, sessionId);
  const known = s?.handoffs?.some(m => m.plan === seen.plan && m.task === seen.task);
  if (!s || !known) throw stale();
  const store = storeOf(familyId, s, seen);
  const a = await readAssignment(store);
  if (a.version !== seen.version || !from.includes(phaseOf(a))) throw stale();
  for (const [i, command] of commands(a).entries()) {
    const result = await applyAssignment(store, "parent", { expected: a.version + i, requestId: crypto.randomUUID(), ...command });
    if (result.status === "history_full") throw new Error("Журнал цього завдання заповнено. Склади новий план.");
    if (result.status !== "applied") throw stale();
  }
}

/** Takes a task back. The parent confirms that the agent has stopped: nothing here can stop it. */
export const withdraw = (familyId: string, sessionId: string, seen: Seen) =>
  answer(familyId, sessionId, seen, ["delivered", "working", "review"], a => {
    const stopped = { kind: "confirmStop", reason: WITHDRAWN };
    if (a.state.stopPending) return [stopped];
    if (phaseOf(a) === "working") return [{ kind: "revoke", reason: WITHDRAWN }, stopped];
    return [{ kind: "revise", instruction: a.state.instruction, reason: WITHDRAWN }];
  });

/** Sends a result back with a remark; the task then waits to be handed over again. */
export const returnWork = (familyId: string, sessionId: string, seen: Seen, remark: string) =>
  answer(familyId, sessionId, seen, ["review"], a => [{ kind: "revise", instruction: a.state.instruction, reason: remark }]);

/** The parent disagrees with a result accepted by his rule: the rule stops first, then the task goes back. */
export async function undoAccepted(familyId: string, sessionId: string, seen: Seen, remark: string) {
  await change(familyId, sessionId, s => changeGrant(s, { kind: "pause" }, null, new Date()));
  await answer(familyId, sessionId, seen, ["verified"], a => {
    if (lastOf(a, "verify")?.actor !== "jarvis") throw stale();
    return [{ kind: "revise", instruction: a.state.instruction, reason: remark }];
  });
}

/** The remark also becomes a standing rule for this agent. Called after the work was returned; a retry adds no second one. */
export async function learn(familyId: string, sessionId: string, seen: Seen, remark: string) {
  const s = await loadSession(familyId, sessionId);
  const m = s?.handoffs?.find(x => x.plan === seen.plan && x.task === seen.task);
  if (!s || !m || s.private) throw stale();
  const pr = (await readAssignment(storeOf(familyId, s, m))).events.findLast(e => e.command.kind === "submit")?.command;
  await addLesson(familyId, {
    id: stableId(handoffId(s.id, m.plan, m.task), "lesson", seen.version), text: remark, owners: [m.owner],
    source: { roomId: s.id, task: m.task, ...(pr?.kind === "submit" ? { pr: pr.pr } : {}) },
  });
}

/** Accepting the work merges and publishes nothing. */
export const acceptWork = (familyId: string, sessionId: string, seen: Seen) =>
  answer(familyId, sessionId, seen, ["review"], () => [{ kind: "verify" }]);

/** A pull request proves work only on the task's own branch prefix and with a commit made after the last handover. */
function proof(prs: PlanPr[], task: string, owner: DevOwner, since: string) {
  return prs.filter(p => p.taskId === task && p.branch.startsWith(`${owner}/`) && Date.parse(p.committedAt) > Date.parse(since))
    .sort((a, b) => b.number - a.number)[0];
}

/** Reads GitHub and records results that appeared. Returns how many. Starts and merges nothing. */
export async function checkResults(familyId: string, sessionId: string, fetchImpl?: typeof fetch) {
  const s = await loadSession(familyId, sessionId);
  if (!s || s.private || planAnswer(s)?.status !== "approved") throw new Error("План не погоджено.");
  const waiting = (await read(familyId, s)).current.filter(h => h.phase === "delivered" || h.phase === "working");
  if (!waiting.length) return 0;
  const prs = await planEvidence(s, fetchImpl);
  let found = 0;
  for (const h of waiting) {
    const store = storeOf(familyId, s, h), id = handoffId(s.id, h.plan, h.task);
    let a = await readAssignment(store);
    const since = lastOf(a, "deliver")?.at;
    const pr = since && proof(prs, h.task, h.owner, since);
    if (!pr) continue;
    // A break between the steps is picked up by the next check from the recorded phase.
    const next = { delivered: { kind: "accept" }, accepted: { kind: "start" }, running: { kind: "submit", pr: pr.number } } as const;
    while (!a.state.stopPending && a.state.phase in next) {
      const step = next[a.state.phase as keyof typeof next];
      const r = await applyAssignment(store, h.owner, { ...step, expected: a.version, requestId: stableId(id, step.kind, a.version) });
      if (r.status !== "applied" && r.status !== "replayed") break;
      a = await readAssignment(store);
    }
    if (a.state.phase === "review") found++;
  }
  return found;
}

/** Merged into main, the newest work on the task, and approved by all three AIs at exactly this commit. */
function sound(s: BrainstormSession, prs: PlanPr[], h: Handoff) {
  const pr = prs.find(p => p.number === h.pr && p.taskId === h.task);
  if (!pr?.merged || prs.some(p => p.taskId === h.task && p.number > pr.number)) return false;
  const review = s.prReviews?.find(r => r.pr === pr.number && r.sha === pr.sha);
  return review?.state === "done" && review.verdict === "approve" && !review.missed?.length;
}

/**
 * Accepts results the parent has allowed to accept without asking; anything unusual is left to him.
 * The right is checked and the use counted in one write right before accepting, so a revoked, paused,
 * expired or spent right stops what was already on its way. Merges, publishes and spends nothing.
 */
export async function acceptByRule(familyId: string, sessionId: string, fetchImpl?: typeof fetch) {
  const s = await loadSession(familyId, sessionId);
  if (!s?.acceptGrant || s.acceptGrant.paused || s.private || planAnswer(s)?.status !== "approved") return 0;
  const ready = (await read(familyId, s)).current.filter(h => h.phase === "review" && s.acceptGrant!.owners.includes(h.owner));
  if (!ready.length) return 0;
  const prs = await planEvidence(s, fetchImpl);
  let accepted = 0;
  for (const h of ready.filter(x => sound(s, prs, x))) {
    const id = handoffId(s.id, h.plan, h.task), use = `${id}#${h.version}`;
    let allowed = false;
    await change(familyId, sessionId, cur => {
      const g = cur.acceptGrant;
      const state = g && grantState(g, new Date());
      // Counted before a break: finishing it is the same use, not a new one.
      const counted = g?.used.includes(use) ?? false;
      allowed = Boolean(g && (state === "active" || (state === "spent" && counted)) && g.owners.includes(h.owner)
        && !cur.private && cur.devPlan?.createdAt === h.plan && planAnswer(cur)?.status === "approved");
      return allowed && !counted ? { ...cur, acceptGrant: { ...g!, used: [...g!.used, use] } } : cur;
    });
    if (!allowed) continue;
    const r = await applyAssignment(storeOf(familyId, s, h), "jarvis", { kind: "verify", expected: h.version, requestId: stableId(id, "rule", h.version) });
    if (r.status === "applied") accepted++;
  }
  return accepted;
}

const CHUNK = 100;
const DONE_DAYS = 7;
export interface OutRoom { id: string; plan: string | null; approved: boolean; handoffs: BrainstormSession["handoffs"] | null; grant?: Grant | null }

/** Existing logs by id; read-only. */
export async function readLogs(familyId: string, ids: readonly string[]) {
  const logs = new Map<string, Assignment>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await forFamily(familyId).select("jobs", "id, payload").eq("type", ASSIGNMENT_TYPE)
      .in("id", ids.slice(i, i + CHUNK)).returns<{ id: string; payload: unknown }[]>();
    if (error) throw new Error("Не вдалося прочитати журнал завдань.");
    for (const row of data ?? []) logs.set(row.id, await readAssignment({ read: async () => row.payload, commit: async () => false }));
  }
  return logs;
}

/** Results to look at, tasks still out though their plan was changed or lost its approval, and what was lately accepted by the parent's rule. Read-only. */
export async function tasksForParent(familyId: string, rooms: readonly OutRoom[], now = new Date()) {
  const marks = rooms.flatMap(room => (room.handoffs ?? []).map(mark => ({ room, mark, id: handoffId(room.id, mark.plan, mark.task) })));
  const logs = await readLogs(familyId, marks.map(x => x.id));
  const found = marks.map(({ room, mark, id }) => {
    const log = logs.get(id);
    if (!log) return null;
    const h = view(mark, log);
    const allowed = room.approved && room.plan === mark.plan;
    const lately = h.byRule && h.at && now.getTime() - Date.parse(h.at) < DONE_DAYS * 86_400_000;
    const kind = lately ? "done" as const : !ACTIVE.has(h.phase) ? null : !allowed ? "recall" as const : h.phase === "review" ? "result" as const : null;
    return kind && h.at ? { key: id, roomId: room.id, kind, text: `${h.task}. ${h.title}`, at: h.at } : null;
  });
  const all = found.filter(x => x !== null);
  // "With an overview": one line for the discussion instead of one for every task.
  const digests = rooms.filter(r => r.grant?.mode === "digest").flatMap(r => {
    const done = all.filter(x => x.kind === "done" && x.roomId === r.id);
    return done.length > 1 ? [{ ...done[0]!, key: `${r.id}-done`, text: `Прийнято завдань: ${done.length}`, at: done.map(x => x.at).sort().at(-1)!, of: done }] : [];
  });
  const folded = new Set(digests.flatMap(d => d.of));
  return [...all.filter(x => !folded.has(x)), ...digests.map(({ of: _of, ...d }) => d)];
}

/** The logs belong to the discussion: deleting it deletes them too. */
export async function deleteHandoffs(familyId: string, s: Pick<BrainstormSession, "id" | "handoffs">) {
  if (!s.handoffs?.length) return;
  const { error } = await forFamily(familyId).delete("jobs").eq("type", ASSIGNMENT_TYPE).in("id", s.handoffs.map(m => handoffId(s.id, m.plan, m.task)));
  if (error) throw new Error("Не вдалося видалити журнал завдань.");
}
